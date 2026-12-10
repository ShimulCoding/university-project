import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";

// Import no application, environment or ORM module in the parent. Every child
// loads the real built parser from an empty cwd and an explicit fake environment.
async function main() {
  const root = path.resolve(__dirname, "../..");
  const parent = path.join(root, ".cache/scalability");
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(path.join(parent, "quota-config-"));
  const preload = path.join(directory, "boundary.cjs");
  await writeFile(preload, `
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),url=require('node:url'),net=require('node:net');
const cwd=${JSON.stringify(directory)};
let deniedReads=0,networkAttempts=0,issuePaths=[];
function guard(value){if(typeof value==='number')return;const file=path.resolve(value instanceof URL?url.fileURLToPath(value):String(value));if(/^\\.env(?:\\.|$)/i.test(path.basename(file))&&path.dirname(file)!==cwd){deniedReads++;throw Object.assign(new Error('Outside dotenv read denied'),{code:'EACCES'});}}
for(const name of ['readFileSync','openSync','readFile','open']){const original=fs[name];fs[name]=function(file,...args){guard(file);return original.call(this,file,...args);};}
for(const name of ['readFile','open']){const original=fsp[name];fsp[name]=async function(file,...args){guard(file);return original.call(this,file,...args);};}
require('node:module').syncBuiltinESMExports();
net.Socket.prototype.connect=function(){networkAttempts++;throw new Error('No network allowed during parser verification');};
process.on('uncaughtExceptionMonitor',error=>{if(Array.isArray(error?.issues))issuePaths=[...new Set(error.issues.flatMap(issue=>Array.isArray(issue.path)&&issue.path.every(part=>typeof part==='string'&&/^[A-Z][A-Z0-9_]*$/.test(part))?[issue.path.join('.')]:[]))];});
process.once('exit',()=>{const forbiddenImports=Object.keys(require.cache).filter(file=>/[\\\\/](@prisma|\\.prisma|@redis|rate-limit-redis)[\\\\/]/.test(file)).length;process.stdout.write(JSON.stringify({quotaConfigurationBoundary:true,deniedReads,networkAttempts,forbiddenImports,issuePaths})+'\\n');if(deniedReads||networkAttempts||forbiddenImports)process.exitCode=1;});
`, { flag: "wx" });

  const osNames = new Set(["PATH", "SYSTEMROOT", "WINDIR", "COMSPEC", "TEMP", "TMP", "PATHEXT", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA"]);
  const os = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => osNames.has(key.toUpperCase()) && typeof value === "string"));
  const base: Record<string, string> = {
    ...os, NODE_ENV: "test", DATABASE_URL: "postgresql://synthetic:synthetic@127.0.0.1:1/not_connected",
    JWT_ACCESS_SECRET: randomBytes(32).toString("hex"), JWT_REFRESH_SECRET: randomBytes(32).toString("hex"),
    MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64"), CLAMD_HOST: "127.0.0.1",
  };
  const shared: Record<string, string> = {
    QUOTA_STORE: "valkey", QUOTA_HOST: "127.0.0.1", QUOTA_PORT: "17433", QUOTA_USERNAME: "configuration_fixture",
    QUOTA_PASSWORD: randomBytes(32).toString("hex"), QUOTA_NAMESPACE: "configuration-fixture", QUOTA_HMAC_KEY: randomBytes(32).toString("hex"), QUOTA_MAX_COUNTER_KEYS: "128",
  };
  type Case = { name: string; values: Record<string, string>; missing?: string; issue?: string };
  const cases: Case[] = [
    { name: "local-test-default", values: {} },
    { name: "local-development-default", values: { NODE_ENV: "development" } },
    { name: "explicit-local-memory", values: { QUOTA_STORE: "memory" } },
    { name: "production-needs-shared", values: { NODE_ENV: "production" }, issue: "QUOTA_STORE" },
    { name: "production-refuses-memory", values: { NODE_ENV: "production", QUOTA_STORE: "memory" }, issue: "QUOTA_STORE" },
    { name: "production-shared-complete", values: { ...shared, NODE_ENV: "production" } },
    { name: "test-shared-complete", values: { ...shared } },
    { name: "private-service-host", values: { ...shared, QUOTA_HOST: "quota" } },
    { name: "unknown-mode", values: { QUOTA_STORE: "unknown" }, issue: "QUOTA_STORE" },
  ];
  for (const key of Object.keys(shared).filter(key => key !== "QUOTA_STORE")) cases.push({ name: `required-${key}`, values: { ...shared }, missing: key, issue: key });
  for (const [key, value] of Object.entries({ ...shared, QUOTA_COMMAND_MS: "500", QUOTA_CONNECT_MS: "1000", QUOTA_MAX_IN_FLIGHT: "4" })) {
    if (key !== "QUOTA_STORE") cases.push({ name: `memory-refuses-${key}`, values: { QUOTA_STORE: "memory", [key]: value }, issue: "QUOTA_STORE" });
  }
  for (const [key, values] of Object.entries({
    QUOTA_HOST: ["external.example.invalid", "http://127.0.0.1"], QUOTA_PORT: ["0", "65536", ""],
    QUOTA_MAX_COUNTER_KEYS: ["0", "1000001"], QUOTA_COMMAND_MS: ["249", "1001"],
    QUOTA_CONNECT_MS: ["249", "5001"], QUOTA_MAX_IN_FLIGHT: ["0", "257"], QUOTA_HMAC_KEY: ["short", "A".repeat(64)],
  })) for (const [index, value] of values.entries()) cases.push({ name: `invalid-${key}-${index}`, values: { ...shared, [key]: value }, issue: key });
  for (const [name, value] of Object.entries({
    access: base.JWT_ACCESS_SECRET!, refresh: base.JWT_REFRESH_SECRET!, store: shared.QUOTA_PASSWORD!, mfa: Buffer.from(base.MFA_ENCRYPTION_KEY!, "base64").toString("hex"),
  })) cases.push({ name: `separate-hmac-${name}`, values: { ...shared, QUOTA_HMAC_KEY: value }, issue: "QUOTA_HMAC_KEY" });

  let checks = 0;
  const results = [];
  for (const test of cases) {
    const environment = { ...base, ...test.values };
    if (test.missing) delete environment[test.missing];
    const result = await new Promise<{ code: number | null; out: string; err: string }>((resolve, reject) => {
      const child = spawn(process.execPath, ["--require", preload, path.join(root, "backend/dist/config/env.js")], { cwd: directory, env: environment, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      let out = "", err = "", bytes = 0;
      const timer = setTimeout(() => child.kill(), 10000);
      const receive = (chunk: Buffer, target: "out" | "err") => { bytes += chunk.length; if (bytes > 256 * 1024) child.kill(); else if (target === "out") out += chunk.toString(); else err += chunk.toString(); };
      child.stdout.on("data", (chunk: Buffer) => receive(chunk, "out")); child.stderr.on("data", (chunk: Buffer) => receive(chunk, "err"));
      child.on("error", () => { clearTimeout(timer); reject(new Error("Configuration child could not start.")); });
      child.on("close", code => { clearTimeout(timer); resolve({ code, out, err }); });
    });
    const markers: { deniedReads: number; networkAttempts: number; forbiddenImports: number; issuePaths: string[] }[] = result.out.split(/\r?\n/).flatMap(line => {
      try { const value = JSON.parse(line); return value.quotaConfigurationBoundary ? [value] : []; } catch { return []; }
    });
    assert.equal(markers.length, 1, `${test.name}: missing/duplicate boundary marker`); checks++;
    const marker = markers[0]!;
    assert.equal(marker.deniedReads + marker.networkAttempts + marker.forbiddenImports, 0, `${test.name}: unexpected boundary action`); checks++;
    if (test.issue) { assert.equal(result.code, 1, `${test.name}: unsafe configuration accepted`); assert(marker.issuePaths.includes(test.issue), `${test.name}: rejected for an unrelated setting`); checks += 2; }
    else { assert.equal(result.code, 0, `${test.name}: valid configuration refused`); checks++; }
    for (const secret of [base.JWT_ACCESS_SECRET!, base.JWT_REFRESH_SECRET!, base.MFA_ENCRYPTION_KEY!, shared.QUOTA_PASSWORD!, shared.QUOTA_HMAC_KEY!]) {
      assert(!(result.out + result.err).includes(secret), `${test.name}: synthetic secret reached output`); checks++;
    }
    results.push({ name: test.name, exitCode: result.code, issuePaths: marker.issuePaths });
  }
  assert(!Object.keys(require.cache).some(file => /[\\/](@prisma|\.prisma|dotenv)[\\/]|[\\/]backend[\\/]src[\\/](app|config[\\/]env)\.[tj]s$/.test(file))); checks++;
  const report = { status: "passed", checks, cases: cases.length, results, ownerEnvBytesRead: 0, applicationRequests: 0, databaseConnections: 0, scope: "Actual built environment parser in bounded isolated child processes; no application or shared-store acceptance" };
  await writeFile(path.join(directory, "report.json"), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ status: report.status, checks, cases: cases.length, boundaryViolations: 0, evidence: path.relative(root, path.join(directory, "report.json")) }));
}

void main().catch(() => { console.error("Quota configuration verification failed; private child diagnostics suppressed."); process.exitCode = 1; });
