// Public schema text is evaluated with a narrow fixture import allowlist.
// Never import app/env loaders or Prisma; enum values are parsed as public data.
// The explicit original baseline is a negative control, never the application parser.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const baselineAt=process.argv.indexOf('--baseline');
if(baselineAt<0||!process.argv[baselineAt+1]||!path.isAbsolute(process.argv[baselineAt+1]))throw Error('An absolute verified Zod 3.25.76 --baseline entry is required.');
const baseline=process.argv[baselineAt+1];
const metadata=JSON.parse(fs.readFileSync(path.join(path.dirname(baseline),'package.json'),'utf8'));
if(metadata.name!=='zod'||metadata.version!=='3.25.76')throw Error('Baseline must be the retained original Zod 3.25.76.');
const reportAt=process.argv.indexOf('--report-directory');
const base=reportAt<0?path.join(root,'.cache/scalability/zod-validation-'+crypto.randomUUID()):path.resolve(process.argv[reportAt+1]);
fs.mkdirSync(base,{recursive:true});
const z3=require(baseline),z4=require('zod');
if(JSON.parse(fs.readFileSync(require.resolve('zod/package.json'),'utf8')).version!=='4.6.7')throw Error('Expected patched Zod 4.6.7.');
const enums={};
const prismaText=fs.readFileSync(path.join(root,'backend/prisma/schema.prisma'),'utf8');
for(const m of prismaText.matchAll(/enum (\w+)\s*\{([^}]+)\}/g)) enums[m[1]]=Object.fromEntries(m[2].split(/\r?\n/).map(x=>x.trim()).filter(x=>/^\w+$/.test(x)).map(x=>[x,x]));
const relativeFiles=[];
for(const dir of fs.readdirSync(path.join(root,'backend/src/modules'))) {
 const filename=`backend/src/modules/${dir}/validations/${dir}.validation.ts`;
 if(fs.existsSync(path.join(root,filename)))relativeFiles.push(filename);
}
relativeFiles.push(...['password-validation','money-validation','pagination-validation','event-scope','app-error','local-seed-policy'].map(x=>`backend/src/utils/${x}.ts`));
const sources=new Map(relativeFiles.map(filename=>[path.resolve(root,filename),fs.readFileSync(path.join(root,filename),'utf8')]));
const envSource=fs.readFileSync(path.join(root,'backend/src/config/env.ts'),'utf8');
const envExtract=envSource.slice(envSource.indexOf('const rawEnvSchema'),envSource.indexOf('const parsedEnv'))+'\nexports.rawEnvSchema=rawEnvSchema;';

const importNames=new Set();
function loadAll(zod){
 const cache=new Map();
 function load(file){
  if(cache.has(file))return cache.get(file);
  const source=sources.get(file);if(!source)throw Error('unapproved source '+file);
  const output={};cache.set(file,output);
  const transpiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const requireSafe=(name)=>{importNames.add(name);if(name==='zod')return zod;if(name==='@prisma/client')return enums;if(name.startsWith('.'))return load(path.resolve(path.dirname(file),name+'.ts'));throw Error('blocked import '+name);};
  vm.runInNewContext(transpiled,{exports:output,require:requireSafe,Buffer,URL,console},{filename:file});return output;
 }
 const schemas={};
 for(const filename of relativeFiles.filter(x=>x.includes('/validations/'))){const values=load(path.resolve(root,filename));for(const [key,value]of Object.entries(values))if(value&&typeof value.safeParse==='function')schemas[filename+':'+key]=value;}
 const context={exports:{},z:zod.z,Buffer,URL,isIP:require('node:net').isIP};vm.runInNewContext(ts.transpileModule(envExtract,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);schemas['config:rawEnvSchema']=context.exports.rawEnvSchema;
 return schemas;
}
const old=loadAll(z3),current=loadAll(z4);
const cuid='c1234567890123456789012345';
function sample(s,key=''){
 const d=s._def,t=d.typeName;
 if(t==='ZodOptional'||t==='ZodNullable'||t==='ZodDefault')return sample(d.innerType,key);
 if(t==='ZodEffects')return key==='amount'?'1.00':sample(d.schema,key);
 if(t==='ZodObject')return Object.fromEntries(Object.entries(d.shape()).map(([k,v])=>[k,sample(v,k)]));
 if(t==='ZodArray')return Array.from({length:d.minLength?.value??1},()=>sample(d.type,key));
 if(t==='ZodNativeEnum')return key==='roleCode'?'EVENT_ADMIN':Object.values(d.values)[0];
 if(t==='ZodEnum')return d.values[0];
 if(t==='ZodLiteral')return d.value;
 if(t==='ZodBoolean')return true;
 if(t==='ZodDate')return new Date('2026-01-01T00:00:00.000Z');
 if(t==='ZodNumber')return Math.max(1,...d.checks.filter(x=>x.kind==='min').map(x=>x.value));
 if(t==='ZodString'){
  if(key==='amount')return '1.00';if(key.toLowerCase().includes('password'))return 'SyntheticPass123!';if(key==='slug')return 'fixture-event';if(key==='enrollmentCode')return 'a'.repeat(64);if(key==='code')return '123456';if(key.toLowerCase().includes('email')||d.checks.some(x=>x.kind==='email'))return 'fixture@example.test';if(d.checks.some(x=>x.kind==='cuid'))return cuid;if(d.checks.some(x=>x.kind==='uuid'))return '00000000-0000-4000-8000-000000000001';
  return 'a'.repeat(Math.max(10,...d.checks.filter(x=>x.kind==='min').map(x=>x.value)));
 }
 throw Error('unhandled '+t+' '+key);
}
function normalize(result){return result.success?{success:true,data:JSON.parse(JSON.stringify(result.data))}:{success:false,paths:result.error.issues.map(x=>x.path),flatten:result.error.flatten()};}
const fixtureResults=[],diffs=[];
for(const [name,schema] of Object.entries(old)){
 if(name==='config:rawEnvSchema')continue;
 const valid=sample(schema);if(name.endsWith(':approvalDecisionSchema'))valid.body.decision='APPROVED';if(name.endsWith(':createUserSchema'))valid.body.roleCodes=['GENERAL_STUDENT'];if(name.endsWith(':assignRoleSchema'))valid.body.roleCode='GENERAL_STUDENT';
 const fixtures=[['generated-valid',valid],['missing',{}],['null',null],['unknown-fields',{...valid,attacker:true}],['invalid-body',{...valid,body:{}}],['invalid-query',{...valid,query:{page:'Infinity',pageSize:'-1'}}]];
 for(const [label,input] of fixtures){const a=normalize(schema.safeParse(input)),b=normalize(current[name].safeParse(input));const acceptanceSame=a.success===b.success;const dataSame=!a.success||!b.success||JSON.stringify(a.data)===JSON.stringify(b.data);fixtureResults.push({name,label,old:a.success,current:b.success,acceptanceSame,dataSame});if(!acceptanceSame||!dataSame)diffs.push({name,label,input,a,b});}
}
const authPairs=[];
for(const email of ['fixture@example.test',' a@example.com ','x@y.c','x+y@example.com','a..b@example.com','a@localhost','"a b"@example.com','a@例子.测试','x\ny@example.com','a@b.123','a@b.corporate']){
 const name='backend/src/modules/auth/validations/auth.validation.ts:internalLoginSchema';
 const input={body:{email,password:'SyntheticPass123!'}};const a=normalize(old[name].safeParse(input)),b=normalize(current[name].safeParse(input));authPairs.push({email,a,b});
}
const configBase={DATABASE_URL:'postgresql://synthetic.invalid/fixture',JWT_ACCESS_SECRET:'a'.repeat(32),JWT_REFRESH_SECRET:'b'.repeat(32),MFA_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64')};
const envResults=[];
for(const [label,input]of [['minimal',configBase],['empty-port',{...configBase,PORT:''}],['missing-secret',{...configBase,JWT_ACCESS_SECRET:undefined}],['unsafe-port',{...configBase,PORT:'9007199254740992'}],['production-no-scanner',{...configBase,NODE_ENV:'production'}],['empty-optional-quota',{...configBase,QUOTA_PORT:''}],['bad-origin',{...configBase,FRONTEND_URL:'javascript:alert(1)'}]]){const a=normalize(old['config:rawEnvSchema'].safeParse(input)),b=normalize(current['config:rawEnvSchema'].safeParse(input));envResults.push({label,a,b});}
const collections=[];
for(const [version,z]of [['3.25.76',z3.z],['4.6.7',z4.z]]){let calls=0;const schema=z.array(z.string().refine(()=>{calls++;return true;})).max(2);const result=schema.safeParse(Array.from({length:1001},()=> 'x'));collections.push({version,calls,success:result.success,issues:result.error?.issues.length});}
const errorExample={};for(const [version,z]of [['3.25.76',z3.z],['4.6.7',z4.z]]){const result=z.object({body:z.object({email:z.string().email(),password:z.string().min(8)})}).safeParse({body:{email:'synthetic-secret-canary',password:'x'}});errorExample[version]={message:'Validation failed.',issues:result.error.flatten()};}
const negatives=[];
function check(label,module,name,input,expected){const key=`backend/src/modules/${module}/validations/${module}.validation.ts:${name}`;const a=old[key].safeParse(input),b=current[key].safeParse(input);if(a.success!==expected||b.success!==expected)throw Error('negative control failed '+label);negatives.push({label,old:a.success,current:b.success,expected});}
for(const [label,password,expected]of [['password-min7','a'.repeat(7),false],['password-min8','a'.repeat(8),true],['password-ascii72','a'.repeat(72),true],['password-ascii73','a'.repeat(73),false],['password-unicode72','আ'.repeat(24),true],['password-unicode75','আ'.repeat(25),false]])check(label,'auth','internalLoginSchema',{body:{email:'fixture@example.test',password}},expected);
check('grant-explicit-consent','auth','mfaGrantSchema',{body:{userId:cuid,currentPassword:'SyntheticPass123!',identityConfirmed:false}},false);
check('grant-no-consent','auth','mfaGrantSchema',{body:{userId:cuid,currentPassword:'SyntheticPass123!'}},false);
check('mfa-bounded-code','auth','mfaVerificationSchema',{body:{code:'1'.repeat(81)}},false);
check('mfa-bad-grant','auth','mfaEnrollmentSchema',{body:{enrollmentCode:'G'.repeat(64)}},false);
check('event-role-global-assignment','users','createUserSchema',{body:{fullName:'Synthetic Test',email:'fixture@example.test',password:'SyntheticPass123!',studentId:'fake-1',roleCodes:['EVENT_ADMIN']}},false);
check('student-needs-id','users','createUserSchema',{body:{fullName:'Synthetic Test',email:'fixture@example.test',password:'SyntheticPass123!',roleCodes:['GENERAL_STUDENT']}},false);
check('role-count-bound','users','createUserSchema',{body:{fullName:'Synthetic Test',email:'fixture@example.test',password:'SyntheticPass123!',studentId:'fake-1',roleCodes:['GENERAL_STUDENT','GENERAL_STUDENT','GENERAL_STUDENT']}},false);
check('team-excludes-system-admin','events','assignEventTeamMemberSchema',{params:{eventLookupKey:'fixture'},body:{email:'fixture@example.test',roleCode:'SYSTEM_ADMIN'}},false);
const report={time:new Date().toISOString(),scope:'public schema text only, controlled VM imports, Prisma enums parsed as data; no env/app/ORM/client/DB import',schemas:Object.keys(old).length,fixtureCount:fixtureResults.length,invalidGenerated:fixtureResults.filter(x=>x.label==='generated-valid'&&!x.old),fixtureResults,diffs,authPairs,envResults,collections,errorExample,negatives,importNames:[...importNames],sources:[...sources,...[[path.join(root,'backend/src/config/env.ts'),envSource],[path.join(root,'backend/prisma/schema.prisma'),prismaText]]].map(([file,source])=>({file:path.relative(root,file),sha256:crypto.createHash('sha256').update(source).digest('hex')})),baseline:{version:metadata.version,entrySha256:crypto.createHash('sha256').update(fs.readFileSync(baseline)).digest('hex'),packageSha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(path.dirname(baseline),'package.json'))).digest('hex'),scope:'Full package integrity and containment must be verified by the invoking helper before execution.'}};
if(report.schemas!==76||report.fixtureCount!==450||report.invalidGenerated.length||report.diffs.length)throw Error('Schema compatibility corpus changed or failed.');
if(report.authPairs.some(x=>x.a.success!==x.b.success))throw Error('Email corpus acceptance changed.');
for(const pair of report.authPairs)if(pair.a.success&&pair.b.success)assert.deepEqual(pair.a.data,pair.b.data,'Email corpus parsed data changed.');
const envDelta=report.envResults.filter(x=>x.a.success!==x.b.success);
if(envDelta.length!==1||envDelta[0].label!=='unsafe-port'||!envDelta[0].a.success||envDelta[0].b.success)throw Error('Unexpected environment schema difference.');
for(const pair of report.envResults)if(pair.a.success&&pair.b.success)assert.deepEqual(pair.a.data,pair.b.data,'Environment corpus parsed data changed.');
if(report.collections[0].calls!==1001||report.collections[1].calls!==0)throw Error('Collection early rejection regression.');
assert(report.collections.every(x=>x.success===false&&x.issues===1),'Both oversized collection controls must reject with a size issue.');
for(const value of Object.values(errorExample)){if(value.message!=='Validation failed.'||!Array.isArray(value.issues.formErrors)||!Array.isArray(value.issues.fieldErrors.body)||Object.keys(value.issues).sort().join(',')!=='fieldErrors,formErrors')throw Error('Flattened validation envelope changed.');if(JSON.stringify(value).includes('synthetic-secret-canary'))throw Error('Input disclosed in flattened validation envelope.');}
fs.writeFileSync(path.join(base,'compatibility.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({schemas:report.schemas,fixtureCount:report.fixtureCount,emailPairs:authPairs.length,environmentPairs:envResults.length,securityControls:negatives.length,acceptanceDifferences:diffs.length,expectedEnvironmentDifference:envDelta[0].label,collections,flattenedEnvelopePreserved:true,inputCanaryDisclosed:false}));
