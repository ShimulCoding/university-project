// Runs every real-browser check against production builds of both apps and a
// throwaway database filled with demo data. One command, nothing to prepare:
//   npm ci --ignore-scripts && npm run db:generate && node scripts/verify-browser.mjs
// Needs Docker (in WSL on Windows) and Microsoft Edge, or another browser through
// VERIFY_BROWSER_CHANNEL (CI uses Playwright's own chromium).
// Refuses to run in a folder holding private settings: use a clean checkout.
// Options: --skip-build, --only=mfa,workspaces ; logs go to .cache/browser-logs.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, createWriteStream, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (...parts) => path.join(root, ...parts);
const skipBuild = process.argv.includes("--skip-build");
const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7).split(",");
const webPort = Number(process.env.BROWSER_WEB_PORT || 3100), apiPort = Number(process.env.BROWSER_API_PORT || 4100);
const web = `http://localhost:${webPort}`, api = `http://localhost:${apiPort}/api`;

for (const file of [".env", "backend/.env", "frontend/.env", "frontend/.env.local", "frontend/.env.production"]) {
  if (existsSync(at(file))) { console.error(`Refusing: ${file} exists here. Run this in a clean checkout, never next to private settings.`); process.exit(1); }
}
mkdirSync(at(".cache", "browser-logs"), { recursive: true });

// Children get only what programs need to run, never inherited application settings.
const system = new Set(["PATH", "HOME", "USER", "LANG", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMDATA", "CI", "PLAYWRIGHT_BROWSERS_PATH"]);
const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => system.has(key.toUpperCase())));
const children = new Set();
function start(name, command, args, { cwd = root, env = {}, stdin = "ignore" } = {}) {
  const child = spawn(command, args, { cwd, env: { ...baseEnv, NEXT_TELEMETRY_DISABLED: "1", ...env }, stdio: [stdin, "pipe", "pipe"], windowsHide: true });
  const log = createWriteStream(at(".cache", "browser-logs", `${name}.log`));
  child.lines = [];
  for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream }).on("line", (line) => { log.write(line + "\n"); child.lines.push(line); if (child.lines.length > 400) child.lines.shift(); });
  children.add(child); child.done = new Promise((resolve) => child.once("close", (code) => { children.delete(child); log.end(); resolve(code ?? 1); }));
  return child;
}
async function run(name, command, args, options) {
  const child = start(name, command, args, options); const code = await child.done;
  if (code !== 0) throw new Error(`${name} failed (${code})\n${child.lines.filter((line) => !line.startsWith('{"event":"http.request"')).slice(-15).join("\n")}`);
  return child;
}
async function until(what, probe, seconds = 60) {
  for (let i = 0; i < seconds * 2; i++) { if (await probe().catch(() => false)) return; await new Promise((resolve) => setTimeout(resolve, 500)); }
  throw new Error(`${what} did not become ready`);
}
const node = process.execPath;
const tsx = at("node_modules", "tsx", "dist", "cli.mjs");
const secret = () => randomBytes(32).toString("hex");

let database;
async function main() {
  database = process.platform === "win32"
    ? start("database", "wsl.exe", ["-d", process.env.MU_WSL_DISTRO || "Ubuntu-24.04", "-u", "root", "--cd", root, "--exec", "/bin/bash", "scripts/production/fixture-db.sh"], { stdin: "pipe" })
    : start("database", "bash", ["scripts/production/fixture-db.sh"], { stdin: "pipe" });
  const connection = (async () => {
    await until("The throwaway database", async () => { if (database.exitCode !== null) throw new Error("exit"); return database.lines.some((line) => line.startsWith('{"runtime"')); }, 240);
    return JSON.parse(database.lines.find((line) => line.startsWith('{"runtime"')));
  })();
  const builds = skipBuild ? [] : [
    run("build-backend", node, [at("node_modules", "typescript", "bin", "tsc"), "-p", "tsconfig.json"], { cwd: at("backend") }),
    run("build-frontend", node, [at("node_modules", "next", "dist", "bin", "next"), "build"], { cwd: at("frontend"), env: { NEXT_PUBLIC_API_BASE_URL: api, NODE_ENV: "production" } }),
  ];
  const [urls] = await Promise.all([connection, ...builds]);
  const standalone = at("frontend", ".next", "standalone", "frontend");
  cpSync(at("frontend", ".next", "static"), path.join(standalone, ".next", "static"), { recursive: true });
  cpSync(at("frontend", "public"), path.join(standalone, "public"), { recursive: true });

  const uploads = at(".cache", "browser-uploads");
  const backendEnv = {
    NODE_ENV: "test", PORT: String(apiPort), FRONTEND_URL: web, DATABASE_URL: urls.runtime, UPLOADS_ROOT: uploads,
    JWT_ACCESS_SECRET: secret(), JWT_REFRESH_SECRET: secret(), MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  };
  const seedEnv = { ...backendEnv, SEED_ADMIN_FULL_NAME: "Browser Admin", SEED_ADMIN_EMAIL: "browser-admin@example.com", SEED_ADMIN_PASSWORD: secret(), ENABLE_LOCAL_DEMO_SEED: "true", SEED_DEMO_PASSWORD: secret() };
  const backend = { cwd: at("backend"), env: seedEnv };
  await run("seed-roles", node, [tsx, "prisma/seed.ts"], { ...backend, env: { ...seedEnv, ENABLE_LOCAL_DEMO_SEED: "false" } });
  await run("seed-demo", node, [tsx, "scripts/seed-demo-runtime-data.ts"], backend);

  start("backend", node, ["dist/server.js"], { cwd: at("backend"), env: backendEnv });
  start("frontend", node, ["server.js"], { cwd: standalone, env: { NODE_ENV: "production", PORT: String(webPort), HOSTNAME: "127.0.0.1", NEXT_PUBLIC_API_BASE_URL: api } });
  await Promise.all([until("Backend", async () => (await fetch(`http://localhost:${apiPort}/readyz`)).ok), until("Frontend", async () => (await fetch(web)).ok)]);

  const suiteEnv = { ...backendEnv, VERIFY_FIXTURE_DATABASE_URL: urls.migration, VERIFY_ISOLATED_RUNTIME: "true", VERIFY_FRONTEND_BASE_URL: web, VERIFY_API_BASE_URL: api,
    VERIFY_BROWSER_CHANNEL: process.env.VERIFY_BROWSER_CHANNEL || "msedge", VERIFY_BROWSER: "1", VERIFY_DESIGN: "1" };
  const suites = {
    policy: ["frontend", "scripts/verify-security-browser.ts"], design: ["frontend", "scripts/verify-design.ts"],
    mfa: ["backend", "scripts/verify-security-mfa-browser.ts"], reset: ["backend", "scripts/verify-security-reset-browser.ts"],
    workspaces: ["backend", "scripts/verify-event-workspaces.ts"], payments: ["backend", "scripts/verify-direct-payments-browser.ts"],
  };
  const failures = [];
  const suite = async (name) => {
    if (only && !only.includes(name)) return;
    const [workspace, script] = suites[name]; const began = Date.now();
    try { const child = await run(`suite-${name}`, node, [tsx, script], { cwd: at(workspace), env: suiteEnv }); console.log(`PASS ${name} (${Math.round((Date.now() - began) / 1000)}s): ${child.lines.filter((line) => /pass/i.test(line)).at(-1) ?? "completed"}`); }
    catch (error) {
      failures.push(name); console.log(`FAIL ${name}: ${error.message}`);
      if (process.env.GITHUB_ACTIONS === "true") console.log(`::error title=Browser suites::${name}`);
    }
  };
  // Signed-in suites share the API's per-address sign-in limits, so they run one
  // after another; the two signed-out suites run beside them.
  await Promise.all([suite("policy"), suite("design"), (async () => { for (const name of ["mfa", "reset", "workspaces", "payments"]) await suite(name); })()]);
  console.log(failures.length ? `BROWSER FAIL (${failures.join(", ")})` : "BROWSER PASS");
  return failures.length ? 1 : 0;
}

let code = 1;
try { code = await main(); } catch (error) { console.error(error.message); }
finally {
  database?.stdin.end();
  for (const child of children) if (child !== database) child.kill();
  await Promise.race([database?.done, new Promise((resolve) => setTimeout(resolve, 15_000))]);
  database?.kill();
}
process.exit(code);
