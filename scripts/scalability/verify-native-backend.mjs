import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {fixtureConfig,fixtureTransactionPooler} from './verify-local-database.mjs';
import {privateConfigurationFile} from './provision-local-database.mjs';
import {toWslPath} from './prepare-local-container.mjs';
const root=path.resolve(fileURLToPath(new URL('../..',import.meta.url)));
let stage='arguments';

export function productionFixtureEnvironment(config) {
  fixtureConfig(config);assert.equal(config.connectionMode,'pgbouncer-transaction');
  const url=new URL(config.runtimeDatabaseUrl);url.hostname='pooler';url.port='6432';url.searchParams.set('connection_limit','2');
  const keys=['JWT_ACCESS_SECRET','JWT_REFRESH_SECRET','MFA_ENCRYPTION_KEY','BCRYPT_SALT_ROUNDS'];
  const values=Object.fromEntries(keys.map(key=>{const value=config.runtimeEnvironment[key];assert(typeof value==='string'&&value.length>0&&!/[\r\n\0]/.test(value));return [key,value];}));
  return {...values,NODE_ENV:'production',PORT:'4000',FRONTEND_URL:'http://127.0.0.1:3300',DATABASE_URL:url.toString(),UPLOADS_ROOT:'/var/lib/university-project/uploads',ENABLE_LOCAL_ADMIN_BOOTSTRAP:'false',TRUST_PROXY_HOPS:'0',UPLOAD_SCAN_REQUIRED:'false',CLAMD_HOST:'127.0.0.1',CLAMD_PORT:'3310',SMTP_HOST:'127.0.0.1',SMTP_PORT:'1',SMTP_USER:'synthetic-unreachable',SMTP_PASS:'synthetic-unreachable',SMTP_FROM:'fixture@example.invalid'};
}
async function docker(args,timeout=30000) {
  return new Promise((resolve,reject)=>{
    const child=spawn('wsl.exe',['-d','Ubuntu-24.04','--user','root','--exec','docker',...args],{windowsHide:true,stdio:['ignore','pipe','pipe']});
    let output='',bytes=0;const timer=setTimeout(()=>child.kill(),timeout);
    child.stdout.on('data',data=>{bytes+=data.length;if(bytes>4*1024*1024)child.kill();else output+=data.toString();});child.stderr.resume();
    child.on('error',()=>{clearTimeout(timer);reject(new Error('Owned native command could not start'));});
    child.on('close',code=>{clearTimeout(timer);if(code===0)resolve(output);else reject(new Error('Owned native command failed'));});
  });
}
async function waitUntil(check,timeout=30000) {
  const deadline=performance.now()+timeout;
  do{if(await check())return;await new Promise(resolve=>setTimeout(resolve,100));}while(performance.now()<deadline);
  throw new Error('Owned process deadline exceeded');
}
async function assertLimits(id,image) {
  const [value]=JSON.parse(await docker(['inspect',id]));
  assert.equal(value.Image,image);assert.equal(value.Config.User,'10001:10001');
  assert.equal(value.HostConfig.ReadonlyRootfs,true);assert.deepEqual(value.HostConfig.CapDrop,['ALL']);
  assert(value.HostConfig.SecurityOpt.includes('no-new-privileges:true'));
  assert.equal(value.HostConfig.NanoCpus,500000000);assert.equal(value.HostConfig.Memory,268435456);assert.equal(value.HostConfig.MemorySwap,268435456);assert.equal(value.HostConfig.PidsLimit,64);
  assert.equal(Object.keys(value.HostConfig.PortBindings??{}).length,0);
  assert(Object.values(value.NetworkSettings.Ports??{}).every(values=>values===null));
  assert.equal(value.HostConfig.Privileged,false);assert.equal(value.HostConfig.RestartPolicy.Name,'no');
  assert(!value.Mounts.some(mount=>mount.Source?.includes('docker.sock')));
  const actual=(await docker(['exec',id,'sh','-c','cat /sys/fs/cgroup/cpu.max /sys/fs/cgroup/memory.max /sys/fs/cgroup/memory.swap.max /sys/fs/cgroup/pids.max'])).trim().split(/\r?\n/);
  assert.deepEqual(actual,['50000 100000','268435456','0','64']);
  return {checks:15,kernelCgroups:actual};
}
export function reviewedImageId(image) {
  assert(typeof image==='string'&&/^sha256:[a-f0-9]{64}$/.test(image),'Supply an explicitly reviewed immutable backend image ID');
  return image;
}
export async function verify(fixtureFile,poolerDirectory,image) {
  reviewedImageId(image);
  stage='private_fixture';
  const config=fixtureConfig(JSON.parse(await readFile(await privateConfigurationFile(fixtureFile),'utf8')));
  const environment=productionFixtureEnvironment(config);
  const metadata=JSON.parse(await readFile(await privateConfigurationFile(path.join(poolerDirectory,'metadata.json')),'utf8'));
  assert.equal(config.database,metadata.database);assert.equal(metadata.imageId,fixtureTransactionPooler.imageId);
  assert(/^mu-scale-local-pg-\d{8}-[a-f0-9]{8}$/.test(metadata.databaseProject));
  assert(/^mu-scale-local-pg-\d{8}-[a-f0-9]{8}-pooler$/.test(metadata.project));
  assert.equal(metadata.project,metadata.databaseProject+'-pooler');
  assert.equal(metadata.network,metadata.databaseProject+'_database');
  const [network]=JSON.parse(await docker(['network','inspect',metadata.network]));
  assert(network.Internal===true&&network.Labels['com.docker.compose.project']===metadata.databaseProject);
  const [pooler]=JSON.parse(await docker(['inspect',metadata.project+'-pooler-1']));
  assert.equal(pooler.Image,metadata.imageId);assert.equal(pooler.State.Status,'running');assert.deepEqual(Object.keys(pooler.NetworkSettings.Networks),[metadata.network]);
  const directory=path.join(await privateConfigurationFile(path.join(root,'.cache/scalability',config.database)),'native-api-'+randomUUID().replaceAll('-',''));
  await mkdir(directory,{mode:0o700});await privateConfigurationFile(directory);
  const file=path.join(directory,'runtime.env');
  await writeFile(file,Object.entries(environment).map(([key,value])=>`${key}=${value}`).join('\n')+'\n',{flag:'wx',mode:0o600});await privateConfigurationFile(file);
  const name='mu-scale-native-api-'+path.basename(directory).slice('native-api-'.length);
  let id,negativeId,checks=0;
  const limits=['--read-only','--cap-drop','ALL','--security-opt','no-new-privileges:true','--cpus','0.5','--memory','256m','--memory-swap','256m','--pids-limit','64','--tmpfs','/tmp:uid=10001,gid=10001,mode=0700,size=16m','--log-driver','local','--log-opt','max-size=5m','--log-opt','max-file=2'];
  try {
    stage='negative_missing_configuration';
    negativeId=(await docker(['run','--detach','--name',name+'-negative','--label','university-project.purpose=isolated-fake-native-startup','--network','none',...limits,image])).trim();assert(/^[a-f0-9]{64}$/.test(negativeId));
    await waitUntil(async()=>{const [value]=JSON.parse(await docker(['inspect',negativeId]));return value.State.Status==='exited';});
    const [negative]=JSON.parse(await docker(['inspect',negativeId]));assert.equal(negative.State.ExitCode,1);assert.equal(negative.State.OOMKilled,false);checks+=2;
    stage='native_production_startup';
    id=(await docker(['run','--detach','--name',name,'--label','university-project.purpose=isolated-fake-native-startup','--network',metadata.network,'--env-file',toWslPath(file),...limits,image])).trim();assert(/^[a-f0-9]{64}$/.test(id));
    const probe=`const paths=[['/health',200],['/readyz',200],['/api/auth/me',401],['/api/events',200]]; for(const [route,status]of paths){const response=await fetch('http://127.0.0.1:4000'+route,{signal:AbortSignal.timeout(5000)});if(response.status!==status)process.exit(1);await response.arrayBuffer();} console.log(JSON.stringify({checks:4,health:true,lifecycleReadiness:true,unauthenticatedDenied:true,publicDataRead:true}));`;
    await waitUntil(async()=>{try{const report=JSON.parse(await docker(['exec',id,'node','--input-type=module','-e',probe]));assert.equal(report.checks,4);return true;}catch{return false;}});
    checks+=4;
    const actual=await assertLimits(id,image);checks+=actual.checks;
    const nativeNode=(await docker(['exec',id,'node','--version'])).trim();assert(/^v24\.\d+\.\d+$/.test(nativeNode));checks++;
    const identityProbe=`const {PrismaClient}=await import('@prisma/client');const db=new PrismaClient({log:[]});try{const rows=await db.$queryRaw\`SELECT current_database() AS database,current_user AS role\`;if(rows.length!==1||rows[0].database!==${JSON.stringify(config.database)}||rows[0].role!==${JSON.stringify(config.database+'_runtime')})process.exitCode=1;else console.log(JSON.stringify({restrictedIdentity:true,migrationCredentialsLoaded:false}));}finally{await db.$disconnect();}`;
    const identity=JSON.parse(await docker(['exec',id,'node','--input-type=module','-e',identityProbe]));assert.equal(identity.restrictedIdentity,true);checks++;
    // Production config cannot turn off enforced scanning. Do not substitute a
    // fake daemon/success for the actual scanner acceptance gate.
    const scanningProbe=`const {env}=await import('./dist/config/env.js');const {uploadScanner,scannerRequired}=await import('./dist/utils/upload-scanner.js');if(env.NODE_ENV!=='production'||env.CLAMD_HOST!=='127.0.0.1'||env.ENABLE_LOCAL_ADMIN_BOOTSTRAP!=='false'||!scannerRequired(env))process.exit(1);let denied=false;try{await uploadScanner.scan(Buffer.from('%PDF-1.4\\n%%EOF\\n'));}catch(error){denied=error.statusCode===503;}if(!denied)process.exit(1);console.log(JSON.stringify({production:true,scannerRequired:true,scannerOutageDenied:true,bootstrapDisabled:true}));`;
    const scanning=JSON.parse(await docker(['exec',id,'node','--input-type=module','-e',scanningProbe]));assert.equal(scanning.production,true);assert.equal(scanning.scannerRequired,true);assert.equal(scanning.scannerOutageDenied,true);checks+=3;
    stage='native_shutdown';const started=performance.now();await docker(['stop','--time','65',id],70000);
    const [stopped]=JSON.parse(await docker(['inspect',id]));assert.equal(stopped.State.Status,'exited');assert.equal(stopped.State.ExitCode,0);assert.equal(stopped.State.OOMKilled,false);checks+=3;
    const result={status:'passed',checks,imageId:image,node:nativeNode,prisma:'6.19.3',productionMode:true,restrictedRole:true,transactionPooler:true,missingConfigurationExit:1,cleanShutdownExit:0,shutdownMs:Math.round(performance.now()-started),kernelCgroups:actual.kernelCgroups,publicPortPublished:false,realScanner:'Not running: no upload accepted or real scanner success claimed',smtp:'Unreachable synthetic local destination; no mail sent',capacity:'Startup/lifecycle only; no request latency, full financial/browser, whole-VPS or concurrency claim'};
    await writeFile(path.join(directory,'startup-evidence.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});return result;
  } finally {
    if(id) {
      const [owned]=JSON.parse(await docker(['inspect',id]));
      assert.equal(owned.Config.Labels['university-project.purpose'],'isolated-fake-native-startup');assert.equal(owned.Image,image);
      if(owned.State.Running)await docker(['stop','--time','65',id],70000);
    }
    if(negativeId) {
      const [owned]=JSON.parse(await docker(['inspect',negativeId]));
      assert.equal(owned.Config.Labels['university-project.purpose'],'isolated-fake-native-startup');assert.equal(owned.Image,image);
      if(owned.State.Running)await docker(['stop','--time','65',negativeId],70000);
    }
    // Stopped containers/private profiles/evidence are retained; no deletion.
  }
}
function selfTest() {
  const database='mu_scale_native_contract_00000000';
  const runtimeDatabaseUrl=`postgresql://${database}_runtime:synthetic-contract@127.0.0.1:16432/${database}`;
  const fixture={schemaVersion:1,purpose:'isolated_fake_scalability',database,connectionMode:'pgbouncer-transaction',pooler:{...fixtureTransactionPooler},runtimeDatabaseUrl,migrationDatabaseUrl:`postgresql://${database}_migration:synthetic-contract@127.0.0.1:15432/${database}`,runtimeEnvironment:{DATABASE_URL:runtimeDatabaseUrl,NODE_ENV:'test',UPLOADS_ROOT:path.join(root,'.cache/scalability',database,'uploads'),SMTP_HOST:'127.0.0.1',JWT_ACCESS_SECRET:'contract-'+ 'a'.repeat(32),JWT_REFRESH_SECRET:'contract-'+ 'b'.repeat(32),MFA_ENCRYPTION_KEY:'A'.repeat(43)+'=',BCRYPT_SALT_ROUNDS:'12'}};
  const environment=productionFixtureEnvironment(fixture);let checks=0;
  const url=new URL(environment.DATABASE_URL);assert.equal(url.hostname,'pooler');assert.equal(url.port,'6432');assert.equal(url.searchParams.get('connection_limit'),'2');checks++;
  assert.equal(environment.NODE_ENV,'production');assert.equal(environment.ENABLE_LOCAL_ADMIN_BOOTSTRAP,'false');assert.equal(environment.UPLOAD_SCAN_REQUIRED,'false');assert.equal(environment.CLAMD_HOST,'127.0.0.1');checks++;
  assert(!Object.keys(environment).some(key=>key.startsWith('VERIFY_')));assert(!Object.values(environment).includes(fixture.migrationDatabaseUrl));checks++;
  for(const mutate of [value=>value.connectionMode='direct',value=>value.database='owner',value=>value.runtimeDatabaseUrl+='?host=/owner/socket',value=>value.runtimeEnvironment.MFA_ENCRYPTION_KEY='bad\nNODE_ENV=development',value=>delete value.runtimeEnvironment.JWT_ACCESS_SECRET,value=>value.pooler.imageId='sha256:'+'0'.repeat(64)]) {
    const candidate=structuredClone(fixture);mutate(candidate);assert.throws(()=>productionFixtureEnvironment(candidate));checks++;
  }
  assert.equal(reviewedImageId('sha256:'+'a'.repeat(64)),'sha256:'+'a'.repeat(64));checks++;
  for(const value of [undefined,'','node:24.22.1-bookworm-slim','sha256:'+'A'.repeat(64),'sha256:'+'a'.repeat(63),'sha256:'+'a'.repeat(64)+'\n']) {assert.throws(()=>reviewedImageId(value));checks++;}
  return {status:'passed',checks,scope:'pure environment derivation only; no Docker/database/private config read'};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if(process.argv.length===3&&process.argv[2]==='--self-test') {try{console.log(JSON.stringify(selfTest()));}catch{console.error('Native environment contracts failed');process.exitCode=1;}}
  else if(process.argv.length===5)verify(process.argv[2],process.argv[3],process.argv[4]).then(result=>console.log(JSON.stringify(result,null,2))).catch(()=>{console.error(JSON.stringify({status:'failed',stage,privateDiagnosticsSuppressed:true}));process.exitCode=1;});
  else{console.error('Supply explicit owned pooled fixture, private pooler directory and reviewed immutable backend image ID');process.exitCode=1;}
}
