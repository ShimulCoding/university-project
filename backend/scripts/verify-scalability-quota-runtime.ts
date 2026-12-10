import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";

// The parent never imports application/env/ORM code. Each bounded Node child
// installs its guards before importing the actual compiled runtime factory.
const childSource = String.raw`
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),url=require('node:url'),net=require('node:net'),http=require('node:http');
const [root,mode]=process.argv.slice(2),cwd=process.cwd();
let checks=0,deniedReads=0,deniedImports=0,deniedNetwork=0,connections=0,requests=0,allowedPort=0;
const check=(condition,message)=>{assert(condition,message);checks++;};
const inside=(parent,candidate)=>{const relative=path.relative(parent,candidate);return relative===''||(!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative));};
function guard(value){
  if(typeof value==='number')return;
  let filename=value instanceof URL?url.fileURLToPath(value):String(value);
  if(process.platform==='win32'&&/^\\\\\?\\[a-z]:\\/i.test(filename))filename=filename.slice(4);
  filename=path.resolve(filename);
  if((/^\.env(?:\.|$)/i.test(path.basename(filename))&&!inside(cwd,filename))||inside(path.join(root,'backend/src'),filename)){
    deniedReads++;throw Object.assign(new Error('Owner configuration/source read denied'),{code:'EACCES'});
  }
}
for(const object of [fs,fs.promises])for(const name of object===fs?['readFileSync','openSync','readFile','open','openAsBlob','copyFileSync','copyFile','cpSync','cp']:['readFile','open','copyFile','cp']){
  const prior=object[name];if(prior)object[name]=function(filename,...args){guard(filename);return prior.call(this,filename,...args);};
}
const load=Module._load;
Module._load=function(request,parent,...args){
  if(/(?:^|[\\/])(?:@prisma|\.prisma)(?:[\\/]|$)/i.test(request)||/(?:^|[\\/])backend[\\/]src(?:[\\/]|$)/i.test(request)){
    deniedImports++;throw new Error('ORM/source import denied before code');
  }
  const filename=Module._resolveFilename(request,parent);
  if(typeof filename==='string'&&inside(path.join(root,'backend'),filename)&&!inside(path.join(root,'backend/dist'),filename)){
    deniedImports++;throw new Error('Unbuilt backend import denied before code');
  }
  if(typeof filename==='string'&&inside(path.join(root,'backend/dist'),filename)&&(/^(?:app|server)\.js$/.test(path.basename(filename))||/[\\/](?:modules|config[\\/]prisma)(?:[\\/.]|$)/.test(filename))){
    deniedImports++;throw new Error('Operational application import denied before code');
  }
  return load.call(this,request,parent,...args);
};
Module.syncBuiltinESMExports();
const connect=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){
  const first=Array.isArray(args[0])?args[0][0]:args[0];
  const options=typeof first==='object'&&first!==null?first:{port:first,host:args[1]};
  if(options.host!=='127.0.0.1'||Number(options.port)!==allowedPort||!allowedPort){deniedNetwork++;throw new Error('Only the owned HTTP listener may be contacted');}
  connections++;return connect.apply(this,args);
};
process.once('exit',()=>{
  const forbiddenImports=Object.keys(require.cache).filter(file=>/[\\/](@prisma|\.prisma)[\\/]|[\\/]backend[\\/]src[\\/]|[\\/]backend[\\/]dist[\\/](?:app|server|config[\\/]prisma)\.js$|[\\/]backend[\\/]dist[\\/]modules[\\/]/.test(file)).length;
  process.stdout.write(JSON.stringify({quotaRuntimeBoundary:true,mode,deniedReads,deniedImports,deniedNetwork,forbiddenImports,connections,requests})+'\n');
  if(deniedReads||deniedImports||deniedNetwork||forbiddenImports)process.exitCode=1;
});
async function main(){
  check(fs.readdirSync(cwd).length===0,'Child cwd was not freshly empty');
  const {createQuotaRuntime}=require(path.join(root,'backend/dist/config/quota-runtime.js'));
  check(Object.keys(require.cache).some(file=>file===path.join(root,'backend/dist/config/env.js')),'Actual built env parser was not imported');
  if(mode==='production'){
    assert.throws(()=>createQuotaRuntime({mode:'memory'}),/Production requires shared request protection/);checks++;
    assert.throws(()=>createQuotaRuntime({mode:'unknown'}),/Invalid quota mode/);checks++;
    check(connections===0,'Production factory rejection attempted networking');
    console.log(JSON.stringify({quotaRuntimeResult:true,status:'passed',mode,checks,policyRequests:0}));return;
  }
  const express=require(path.join(root,'node_modules/express'));
  const {RequestWork,bindRequestWork,readinessHandler}=require(path.join(root,'backend/dist/utils/request-work.js'));
  const {bindQuotaRuntime,delegateQuota,quotaErrorHandler}=require(path.join(root,'backend/dist/security/quota-context.js'));
  const policies=['auth','login','session','mfa','upload','mutation','documents','reports'];
  const limits={auth:10,login:10,session:30,mfa:200,upload:30,mutation:240,documents:120,reports:5};
  assert.throws(()=>createQuotaRuntime({mode:'unknown'}),/Invalid quota mode/);checks++;
  assert.throws(()=>createQuotaRuntime(null),/Invalid quota mode/);checks++;
  const runtimes=[],works=[],endpoints=[];
  function fixture(){
    const runtime=createQuotaRuntime(),work=new RequestWork(),app=express();runtimes.push(runtime);works.push(work);
    check(runtime.mode==='memory'&&runtime.isReady,'Default test runtime is not ready memory mode');
    assert.deepEqual(Object.keys(runtime.middleware).sort(),[...policies].sort());checks++;
    check(Object.isFrozen(runtime.middleware),'Policy registration map is mutable');
    app.use(bindRequestWork(work),bindQuotaRuntime(runtime));
    // Synthetic identities exist only in this loopback fixture; no auth policy
    // or production route accepts this test header.
    app.use((request,_response,next)=>{request.auth={userId:request.get('x-fixture-actor')||'fixture-account'};next();});
    app.get('/ready',readinessHandler(work,()=>runtime.isReady));
    for(const policy of policies.filter(value=>value!=='login'))app.all('/'+policy,delegateQuota(policy),(_request,response)=>response.sendStatus(204));
    app.post('/login/success',delegateQuota('login'),(_request,response)=>response.sendStatus(204));
    app.post('/login/fail',delegateQuota('login'),(_request,response)=>response.sendStatus(401));
    const router=express.Router();router.post('/skip',delegateQuota('mutation'),(_request,response)=>response.sendStatus(204));app.use('/api/auth',router);
    app.use(quotaErrorHandler);
    app.use((_error,_request,response,_next)=>response.status(500).json({message:'Synthetic fixture failure'}));
    return {runtime,work,app};
  }
  const first=fixture(),second=fixture();
  await first.runtime.start();await second.runtime.start();
  // Dispatch directly so each fixture sees the same /api/auth baseUrl as the
  // application. Mounting under /first would alter the production skip input.
  const server=http.createServer((request,response)=>{
    const selected=request.url.startsWith('/first/')?first:second;
    request.url=request.url.replace(/^\/(?:first|second)/,'');selected.app(request,response);
  }).listen({host:'127.0.0.1',port:0});
  await new Promise((resolve,reject)=>{server.once('error',reject);if(server.listening)resolve();else server.once('listening',resolve);});
  const address=server.address();check(address&&typeof address!=='string'&&address.address==='127.0.0.1','Listener did not bind loopback');allowedPort=address.port;
  const agent=new http.Agent({keepAlive:true});
  async function request(endpoint,method='POST',actor='fixture-account'){
    requests++;
    const result=await new Promise((resolve,reject)=>{
      const request=http.request({host:'127.0.0.1',port:allowedPort,path:endpoint,method,agent,headers:{'x-fixture-actor':actor}},response=>{
        let body='';response.setEncoding('utf8');response.on('data',chunk=>{body+=chunk;});response.on('end',()=>resolve({status:response.statusCode,headers:response.headers,body}));
      });request.on('error',reject);request.end();
    });
    await new Promise(resolve=>setImmediate(resolve));
    return result;
  }
  function headers(result,limit,remaining){
    check(result.headers['ratelimit-policy']===limit+';w=900','Policy did not retain its actual 15 minute window/default limit');
    const match=/^limit=(\d+), remaining=(\d+), reset=(\d+)$/.exec(result.headers.ratelimit||'');
    check(match&&Number(match[1])===limit&&Number(match[2])===remaining&&Number(match[3])>0&&Number(match[3])<=900,'Rate limit header allowance/reset mismatch');
    check(result.headers['x-ratelimit-limit']===undefined,'Legacy rate-limit headers unexpectedly enabled');
  }
  try{
    check((await request('/first/ready','GET')).status===200,'Ready runtime did not serve readiness');
    // More than one complete login budget of successes must refund each charge.
    for(let index=0;index<12;index++){
      const result=await request('/first/login/success');check(result.status===204,'Successful login consumed a lasting failure allowance');headers(result,10,9);
      check(first.work.activeCount===0,'Successful login refund released response before tracked work settled');
    }
    for(const policy of policies){
      const limit=limits[policy],endpoint=policy==='login'?'/first/login/fail':'/first/'+policy;
      for(let index=0;index<limit;index++){
        const result=await request(endpoint);check(result.status===(policy==='login'?401:204),'Actual default quota denied before its allowance');headers(result,limit,limit-index-1);
      }
      const denied=await request(endpoint);check(denied.status===429,'Actual default quota allowed request beyond its allowance');headers(denied,limit,0);
      check(Number(denied.headers['retry-after'])>0&&Number(denied.headers['retry-after'])<=900,'Exhausted quota lacks its actual reset retry bound');
      const other=await request(endpoint,'POST','second-fixture-account');
      check(other.status===(['auth','login','session','mfa'].includes(policy)?429:204),'IP/account quota identity boundary changed');
      check(first.work.activeCount===0,'Policy work lease remained after completed request');
    }
    // The second binding was installed before exhausting the first. It must
    // retain fresh independent stores while the first stays exhausted.
    const separate=await request('/second/auth');check(separate.status===204,'Second app runtime was replaced by the first binding');headers(separate,10,9);
    check((await request('/first/auth')).status===429,'Second app binding overwrote first app counters');
    await first.runtime.close();check(!first.runtime.isReady,'Closed runtime still reports ready');
    await assert.rejects(first.runtime.start(),/closed/);checks++;
    check((await request('/first/ready','GET')).status===503,'Closed runtime did not fail readiness');
    for(const policy of policies){
      const result=await request(policy==='login'?'/first/login/fail':'/first/'+policy,'POST','new-after-close');
      check(result.status===503,'Closed runtime allowed policy consumption');
      check(result.headers['cache-control']==='private, no-store'&&result.headers['retry-after']==='1','Unavailable quota response lost privacy/retry headers');
    }
    check((await request('/first/mutation','GET')).status===204,'Closed runtime denied unchanged mutation GET skip');
    check((await request('/first/api/auth/skip')).status===204,'Closed runtime denied unchanged auth route mutation skip');
    check(first.work.activeCount===0,'Closed runtime retained rejected/skipped work');
    check((await request('/second/ready','GET')).status===200,'Closing first runtime affected second readiness');
    second.runtime.destroy();second.runtime.destroy();check(!second.runtime.isReady,'Destroyed runtime still reports ready');
    await assert.rejects(second.runtime.start(),/closed/);checks++;
    check((await request('/second/ready','GET')).status===503,'Destroyed runtime did not fail readiness');
    for(const policy of policies)check((await request(policy==='login'?'/second/login/fail':'/second/'+policy,'POST','new-after-destroy')).status===503,'Destroyed runtime allowed policy consumption');
    check((await request('/second/mutation','GET')).status===204,'Destroyed runtime denied mutation GET skip');
    check((await request('/second/api/auth/skip')).status===204,'Destroyed runtime denied auth route skip');
    check(works.every(work=>work.activeCount===0),'Completed fixtures retained work leases');
    check(fs.readdirSync(cwd).length===0,'Runtime read/created child configuration');
    console.log(JSON.stringify({quotaRuntimeResult:true,status:'passed',mode,checks,policyRequests:requests,policies:limits,windowMs:900000,mockedStores:false,fullAppClaim:false,databaseConnections:0}));
  }finally{
    for(const runtime of runtimes)runtime.destroy();
    agent.destroy();server.closeAllConnections();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  }
}
main().catch(()=>{console.error(JSON.stringify({quotaRuntimeFailure:true,kind:'FixtureFailure',checks}));process.exitCode=1;});
`;

type ChildResult = { code: number | null; out: string; err: string; timedOut: boolean };
async function bounded(command: string, args: string[], environment: NodeJS.ProcessEnv, cwd: string, timeoutMs = 60_000): Promise<ChildResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: environment, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "", bytes = 0, timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    const receive = (chunk: Buffer, stream: "out" | "err") => {
      bytes += chunk.length;
      if (bytes > 256 * 1024) { timedOut = true; child.kill(); }
      else if (stream === "out") out += chunk.toString(); else err += chunk.toString();
    };
    child.stdout.on("data", (chunk: Buffer) => receive(chunk, "out")); child.stderr.on("data", (chunk: Buffer) => receive(chunk, "err"));
    child.on("error", () => { clearTimeout(timer); reject(new Error("Quota runtime child could not start.")); });
    child.on("close", code => { clearTimeout(timer); resolve({ code, out, err, timedOut }); });
  });
}

async function main() {
  const root = path.resolve(__dirname, "../..");
  const cache = path.join(root, ".cache/scalability"); await mkdir(cache, { recursive: true });
  const directory = await mkdtemp(path.join(cache, "quota-runtime-"));
  assert.equal(await realpath(directory), directory);
  const osNames = new Set(["PATH", "SYSTEMROOT", "WINDIR", "COMSPEC", "TEMP", "TMP", "PATHEXT", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA"]);
  const os = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => osNames.has(key.toUpperCase()) && typeof value === "string"));
  assert.equal(process.platform, "win32", "This fixture requires its reviewed private Windows ACL setup.");
  const literal = `'${directory.replaceAll("'", "''")}'`;
  const aclScript = `$taskDirectory=${literal}; $taskSid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User; $taskAcl=New-Object System.Security.AccessControl.DirectorySecurity; $taskAcl.SetAccessRuleProtection($true,$false); $taskAcl.SetOwner($taskSid); $taskAcl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($taskSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))); Set-Acl -LiteralPath $taskDirectory -AclObject $taskAcl -ErrorAction Stop; $taskCheck=Get-Acl -LiteralPath $taskDirectory -ErrorAction Stop; if($taskCheck.Access.Count -ne 1 -or $taskCheck.Access[0].IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value -ne $taskSid.Value -or $taskCheck.Access[0].AccessControlType -ne 'Allow'){throw 'Private fixture ACL required'}`;
  const acl = await bounded("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", aclScript], os, root, 30_000);
  assert.equal(acl.code, 0, "Private synthetic fixture ACL could not be established."); assert(!acl.timedOut);
  const script = path.join(directory, "runtime-child.cjs"); await writeFile(script, childSource, { flag: "wx" });
  const base: Record<string, string> = {
    ...os, NODE_ENV: "test", QUOTA_STORE: "memory", DATABASE_URL: "postgresql://synthetic:synthetic@127.0.0.1:1/not_connected",
    JWT_ACCESS_SECRET: randomBytes(32).toString("hex"), JWT_REFRESH_SECRET: randomBytes(32).toString("hex"),
    MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64"), CLAMD_HOST: "127.0.0.1",
  };
  const shared = { QUOTA_STORE: "valkey", QUOTA_HOST: "127.0.0.1", QUOTA_PORT: "17433", QUOTA_USERNAME: "runtime_fixture",
    QUOTA_PASSWORD: randomBytes(32).toString("hex"), QUOTA_NAMESPACE: "runtime-fixture", QUOTA_HMAC_KEY: randomBytes(32).toString("hex"), QUOTA_MAX_COUNTER_KEYS: "128" };
  let checks = 2;
  const results: (Record<string, unknown> & { boundary: Record<string, unknown> })[] = [];
  for (const mode of ["memory", "production"]) {
    const cwd = path.join(directory, mode); await mkdir(cwd); assert.deepEqual(await readdir(cwd), []); checks++;
    const environment = mode === "memory" ? base : { ...base, ...shared, NODE_ENV: "production" };
    const result = await bounded(process.execPath, [script, root, mode], environment, cwd);
    const protocol = result.out.split(/\r?\n/).flatMap(line => { try { return [JSON.parse(line) as Record<string, unknown>]; } catch { return []; } });
    const boundaries = protocol.filter(value => value.quotaRuntimeBoundary === true), outcomes = protocol.filter(value => value.quotaRuntimeResult === true);
    if (result.code !== 0 || result.timedOut) {
      const failures = result.err.split(/\r?\n/).flatMap(line => { try { const value = JSON.parse(line); return value.quotaRuntimeFailure === true && value.kind === "FixtureFailure" && Number.isSafeInteger(value.checks) ? [{ kind: "FixtureFailure", checks: value.checks }] : []; } catch { return []; } });
      await writeFile(path.join(directory, "failure-report.json"), JSON.stringify({ mode, code: result.code, timedOut: result.timedOut, failures, boundaries }, null, 2) + "\n", { flag: "wx" });
    }
    assert.equal(boundaries.length, 1, "Runtime fixture needs exactly one boundary report."); checks++;
    const boundary = boundaries[0]!;
    for (const key of ["deniedReads", "deniedImports", "deniedNetwork", "forbiddenImports"]) { assert.equal(boundary[key], 0, "Runtime fixture crossed a private boundary."); checks++; }
    assert.equal(result.code, 0, "Built runtime verification failed; private child diagnostics suppressed."); checks++;
    assert(!result.timedOut, "Runtime child exceeded its bounded deadline/output."); checks++;
    assert.equal(outcomes.length, 1, "Runtime fixture needs exactly one result."); checks++;
    const outcome = outcomes[0]!;
    assert.equal(outcome.status, "passed"); assert.equal(outcome.mode, mode); assert(Number.isSafeInteger(outcome.checks) && Number(outcome.checks) > 0); checks += 3;
    for (const secret of [base.JWT_ACCESS_SECRET!, base.JWT_REFRESH_SECRET!, base.MFA_ENCRYPTION_KEY!, shared.QUOTA_PASSWORD, shared.QUOTA_HMAC_KEY]) { assert(!(result.out + result.err).includes(secret), "Synthetic secret reached child output."); checks++; }
    assert.deepEqual(await readdir(cwd), []); checks++;
    results.push({ ...outcome, boundary });
  }
  assert(!Object.keys(require.cache).some(file => /[\\/](@prisma|\.prisma|dotenv)[\\/]|[\\/]backend[\\/](?:src|dist)[\\/]/.test(file))); checks++;
  const builtInputs = [];
  for (const file of ["config/quota-runtime.js", "config/rate-limit.js", "middlewares/sensitive-action-limits.js", "security/quota-context.js", "utils/request-work.js", "utils/quota-request-work.js"])
    builtInputs.push({ path: "backend/dist/" + file, sha256: createHash("sha256").update(await readFile(path.join(root, "backend/dist", file))).digest("hex") });
  const report = { status: "passed", checks, childChecks: results.reduce((sum, value) => sum + Number(value.checks), 0), runtime: process.version, results, builtInputs,
    ownerEnvBytesRead: 0, databaseConnections: 0, sharedStoreConnections: 0, scope: "Actual compiled quota runtime/factory and Express delegates; exact memory budgets/default windows, clean bounded private children; no operational app/database/shared-mode acceptance" };
  await writeFile(path.join(directory, "report.json"), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ status: "passed", checks, childChecks: report.childChecks, policyRequests: results.reduce((sum, value) => sum + Number(value.policyRequests), 0), ownerEnvBytesRead: 0, databaseConnections: 0, evidence: path.relative(root, path.join(directory, "report.json")) }));
}

void main().catch(() => { console.error("Quota runtime verification failed; private child diagnostics suppressed."); process.exitCode = 1; });
