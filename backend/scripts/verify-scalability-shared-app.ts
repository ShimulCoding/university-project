import assert from "node:assert/strict";
import { fork, execFile, type ChildProcess } from "node:child_process";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import type { Server } from "node:http";
import { createServer as createTcpServer, connect as connectTcp, type Socket } from "node:net";
import type { SharedQuotaConfig, QuotaPolicy } from "../src/security/quota-adapter";

// No executable application, environment, database or package imports precede
// the materialized-workspace proof. In particular, root invocation must refuse
// before the legacy generated Prisma client can attempt dotenv loading.
const root = path.resolve(__dirname, "../..");
interface Boundary {
  requireVerificationWorkspace(options: { executionOnly: boolean }): Promise<string>;
  workspaceBoundaryStatistics(): { outsideSourceReadAttempts: number; outsideModuleResolutions: number; outsideNativeLoadAttempts: number };
}
const boundary = require(path.join(root, "scripts/scalability/verification-workspace-boundary.mjs")) as Boundary;
const image = "sha256:48332870af354a799964c0012ae1194a0bf2bf894eb508f945810596dc2d8d11";
const fixtureNamespace = "quota-pressure-56c7d5ea787f407f8ea8a35e29698bd3";
type Fixture = SharedQuotaConfig & { container: string; image: string; network: string; nativeDirectory: string };
type CloseProof = { unexpectedParentLoss: boolean; active: number; violations: number };
type Worker = { child: ChildProcess; port: number; pid: number; expectedExit: number; closeProof(): CloseProof[]; secretsObserved(): boolean; diagnostics(): Record<string, unknown> };
type FaultProxy = { readonly port: number; readonly rejectedConnections: number; partition(): void; heal(): void; close(): Promise<void> };
const ownedProxies = new WeakSet<FaultProxy>();
interface Raw { isOpen: boolean; connect(): Promise<unknown>; sendCommand(command: string[]): Promise<unknown>; destroy(): void }
type Observation = { status: number; retry: string | null; cache: string | null; bytes: Buffer; cookies: string };
type EndpointIdentity = { nonce: string; namespace: string; sourceHash: string; parentPid: number; workerPid: number };
const exec = promisify(execFile);
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
let phase = "workspace-boundary", checks = 0, actual = 0, expected = 0;
function check(value: unknown) { assert(value, "Shared application verification assertion failed"); checks++; }
function equal(value: number, wanted: number) { actual = value; expected = wanted; check(value === wanted); }
function contained(filename: string) {
  const relative = path.relative(root, path.resolve(filename));
  check(Boolean(relative) && !relative.startsWith("..") && !path.isAbsolute(relative));
  return path.resolve(filename);
}
function noEscapes() {
  const s = boundary.workspaceBoundaryStatistics();
  equal(s.outsideSourceReadAttempts + s.outsideModuleResolutions + s.outsideNativeLoadAttempts, 0);
}
function endpointPort(value: unknown, expected: EndpointIdentity): number {
  const v = value as Record<string, unknown> | null;
  const keys = ["type", "nonce", "namespace", "sourceHash", "parentPid", "workerPid", "kind", "host", "port", "upstreamHost", "upstreamPort"].sort().join("|");
  const valid = v !== null && typeof v === "object" && !Array.isArray(v) && Object.keys(v).sort().join("|") === keys &&
    v.type === "quota-endpoint" && v.nonce === expected.nonce && /^[a-f0-9]{32}$/.test(expected.nonce) &&
    v.namespace === expected.namespace && v.sourceHash === expected.sourceHash && /^[a-f0-9]{64}$/.test(expected.sourceHash) &&
    v.parentPid === expected.parentPid && v.workerPid === expected.workerPid &&
    v.host === "127.0.0.1" && v.upstreamHost === "127.0.0.1" && v.upstreamPort === 17433 &&
    typeof v.port === "number" && Number.isInteger(v.port) && v.port > 0 && v.port <= 65535 &&
    ((v.kind === "direct" && v.port === 17433) || (v.kind === "relay" && v.port !== 17433));
  if (!valid) throw new Error("Invalid owned quota worker initialization");
  return v!.port as number;
}
function ownedProxyPort(proxy?: FaultProxy): number {
  if (proxy !== undefined && !ownedProxies.has(proxy)) throw new Error("Unowned quota relay descriptor");
  return proxy?.port ?? 17433;
}
function protocolSelfTest() {
  const expected: EndpointIdentity = { nonce: "a".repeat(32), namespace: `${fixtureNamespace}:${"b".repeat(32)}`, sourceHash: "c".repeat(64), parentPid: 11, workerPid: 12 };
  const value = { type: "quota-endpoint", ...expected, kind: "direct", host: "127.0.0.1", port: 17433, upstreamHost: "127.0.0.1", upstreamPort: 17433 };
  equal(endpointPort(value, expected), 17433);
  equal(endpointPort({ ...value, kind: "relay", port: 50000 }, expected), 50000);
  const invalid: unknown[] = [undefined, null, [], {}, { ...value, extra: true },
    { ...value, nonce: "d".repeat(32) }, { ...value, namespace: "other" }, { ...value, sourceHash: "d".repeat(64) },
    { ...value, parentPid: 99 }, { ...value, workerPid: 99 }, { ...value, type: "other" }, { ...value, kind: "other" },
    { ...value, host: "localhost" }, { ...value, upstreamHost: "localhost" }, { ...value, upstreamPort: 15432 },
    { ...value, port: "17433" }, { ...value, port: 0 }, { ...value, port: 65536 },
    { ...value, port: 15432 }, { ...value, kind: "relay", port: 17433 }];
  for (const candidate of invalid) { assert.throws(() => endpointPort(candidate, expected), /Invalid owned quota worker initialization/); checks++; }
  equal(ownedProxyPort(), 17433);
  assert.throws(() => ownedProxyPort(Object.freeze({ port: 15432 }) as FaultProxy), /Unowned quota relay descriptor/); checks++;
  console.log(JSON.stringify({ status: "passed", phase: "worker-protocol", checks, cases: invalid.length + 2, capacityClaim: false }));
}
function fakeDatabaseTarget() {
  const { fixtureDatabaseBoundary } = require("./helpers/fixture-boundary") as typeof import("./helpers/fixture-boundary");
  const database = fixtureDatabaseBoundary(process.env.DATABASE_URL!, process.env.VERIFY_FIXTURE_DATABASE_URL!);
  check(database === "mu_scale_cebdcb0b5157492e9d773cf74d5c65ca");
  for (const value of [process.env.DATABASE_URL!, process.env.VERIFY_FIXTURE_DATABASE_URL!]) {
    const url = new URL(value); check(url.hostname === "127.0.0.1" && url.port === "15432");
  }
}
async function bounded<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([promise, new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("Bounded operation exceeded deadline")), ms); })]); }
  finally { clearTimeout(timer); }
}
// Owned loopback relay only: never inspect/log AUTH or application bytes, and
// never restart, flush or alter the approved store or its persisted counters.
async function faultProxy(f: Fixture): Promise<FaultProxy> {
  check(f.host === "127.0.0.1" && f.port === 17433);
  let blocked = false, closed = false, rejected = 0;
  const sockets = new Set<Socket>();
  const server = createTcpServer(incoming => {
    if (blocked || closed) { rejected++; incoming.destroy(); return; }
    const outgoing = connectTcp({ host: f.host, port: f.port });
    sockets.add(incoming); sockets.add(outgoing);
    const dispose = () => { incoming.destroy(); outgoing.destroy(); };
    incoming.on("error", dispose); outgoing.on("error", dispose);
    incoming.once("close", () => { sockets.delete(incoming); outgoing.destroy(); });
    outgoing.once("close", () => { sockets.delete(outgoing); incoming.destroy(); });
    incoming.pipe(outgoing); outgoing.pipe(incoming);
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); check(address && typeof address !== "string");
  const proxy: FaultProxy = Object.freeze({
    port: (address as { port: number }).port,
    get rejectedConnections() { return rejected; },
    partition() { blocked = true; for (const socket of sockets) socket.destroy(); },
    heal() { check(!closed); blocked = false; },
    async close() {
      if (closed) return; closed = true; blocked = true; ownedProxies.delete(proxy);
      for (const socket of sockets) socket.destroy();
      await bounded(new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())), 5000);
    },
  });
  ownedProxies.add(proxy); return proxy;
}
async function profile(filename: string): Promise<Fixture> {
  contained(filename);
  const provider = require(path.join(root, "scripts/scalability/provision-local-database.mjs")) as { privateConfigurationFile(filename: string): Promise<string> };
  const file = await provider.privateConfigurationFile(filename);
  const f = JSON.parse(await readFile(file, "utf8")) as Fixture;
  check(f.host === "127.0.0.1" && f.port === 17433 && f.namespace === fixtureNamespace && f.container === "mu-scale-quota-pressure-e5275acd218a45e78c6bb78969aac6ce" && f.image === image);
  check(typeof f.username === "string" && typeof f.password === "string" && typeof f.hmacKey === "string" && typeof f.network === "string" && typeof f.nativeDirectory === "string");
  return { ...f, maxCounterKeys: 128, trustedProxyHops: 0 };
}
async function inspect(f: Fixture) {
  const nativeDirectory = `/var/lib/university-project-test-quota/${f.container}`;
  check(f.nativeDirectory === nativeDirectory && f.network === "mu-scale-local-pg-20261012-3cee55ba_database");
  const osNames = new Set(["PATH", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "USERPROFILE", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432"]);
  const environment = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => osNames.has(key.toUpperCase()) && typeof value === "string"));
  const wsl = path.win32.join(process.env.SYSTEMROOT ?? "C:\\Windows", "System32", "wsl.exe");
  // Select the owned local daemon explicitly. Neither Windows WSLENV nor a
  // Linux Docker context/user configuration may redirect this inspection.
  const result = await exec(wsl, ["-d", "Ubuntu-24.04", "-u", "root", "--exec", "/usr/bin/env", "-i", "PATH=/usr/bin:/bin", "/usr/bin/docker", "--host", "unix:///var/run/docker.sock", "--config", nativeDirectory, "inspect", f.container], { env: environment, windowsHide: true, timeout: 15000, maxBuffer: 100000 });
  const entries = JSON.parse(result.stdout) as Array<{ Image: string; Config: { User: string; Labels: Record<string, string> }; State: { Running: boolean; OOMKilled: boolean }; HostConfig: { ReadonlyRootfs: boolean; NanoCpus: number; Memory: number; MemorySwap: number }; NetworkSettings: { Networks: Record<string, unknown>; Ports: Record<string, unknown> } }>;
  equal(entries.length, 1); const v = entries[0]!;
  check(v.Image === image && v.Config.Labels["mu.scale.quota.pressure"] === fixtureNamespace && v.State.Running && !v.State.OOMKilled);
  check(v.Config.User === "10001:10001" && v.HostConfig.ReadonlyRootfs && v.HostConfig.NanoCpus === 250000000 && v.HostConfig.Memory === 67108864 && v.HostConfig.MemorySwap === v.HostConfig.Memory);
  check(Object.keys(v.NetworkSettings.Networks).join() === f.network && !Object.values(v.NetworkSettings.Ports).some(Boolean));
}
function workerEnvironment(f: Fixture, namespace: string, quotaPort: number): NodeJS.ProcessEnv {
  // Parent is launched by the reviewed fake-target dispatcher. Copy only its
  // explicit fixture/application allowlist, never an owner environment wholesale.
  const keys = new Set(["PATH", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "USERPROFILE", "PROGRAMFILES", "PROGRAMFILES(X86)", "SYSTEMDRIVE", "NODE_ENV", "PORT", "FRONTEND_URL", "DATABASE_URL", "ENABLE_LOCAL_ADMIN_BOOTSTRAP", "JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET", "MFA_ENCRYPTION_KEY", "BCRYPT_SALT_ROUNDS", "UPLOADS_ROOT", "ACCESS_TOKEN_TTL", "REFRESH_TOKEN_TTL", "ACCESS_TOKEN_COOKIE_NAME", "REFRESH_TOKEN_COOKIE_NAME", "UPLOAD_SCAN_REQUIRED", "CLAMD_HOST", "CLAMD_PORT", "CLAMD_TIMEOUT_MS", "VERIFY_ISOLATED_RUNTIME", "VERIFY_FIXTURE_DATABASE_URL", "VERIFY_FIXTURE_CONNECTION_MODE"]);
  const selected = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => keys.has(key.toUpperCase()) && value !== undefined));
  return { ...selected, TSX_TSCONFIG_PATH: path.join(root, "backend/tsconfig.json"), TRUST_PROXY_HOPS: "0", QUOTA_STORE: "valkey", QUOTA_HOST: f.host, QUOTA_PORT: String(quotaPort), QUOTA_USERNAME: f.username, QUOTA_PASSWORD: f.password, QUOTA_NAMESPACE: namespace, QUOTA_HMAC_KEY: f.hmacKey, QUOTA_MAX_COUNTER_KEYS: "128" };
}
async function sourceHash() { return createHash("sha256").update(await readFile(__filename)).digest("hex"); }
async function startWorker(file: string, f: Fixture, namespace: string, proxy?: FaultProxy): Promise<Worker> {
  check(f.host === "127.0.0.1" && f.port === 17433);
  const quotaPort = ownedProxyPort(proxy);
  const expectedHash = await sourceHash();
  const nonce = randomUUID().replaceAll("-", "");
  // Use explicit copied preloads; no original repository loader fallback.
  const execArgv = ["--import", pathToFileURL(path.join(root, "scripts/scalability/verification-workspace-bootstrap.mjs")).href, "--import", pathToFileURL(path.join(root, "node_modules/tsx/dist/loader.mjs")).href];
  const child = fork(__filename, ["--worker", file, namespace, nonce], { cwd: process.cwd(), env: workerEnvironment(f, namespace, f.port), execArgv, windowsHide: true, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let output = "", errors = "", exitObserved = false, closeObserved = false;
  child.once("exit", () => { exitObserved = true; });
  child.once("close", () => { closeObserved = true; });
  child.stdout?.on("data", (value: Buffer) => { output += value.toString(); if (output.length + errors.length > 1048576) child.kill(); });
  child.stderr?.on("data", (value: Buffer) => { errors += value.toString(); if (output.length + errors.length > 1048576) child.kill(); });
  try {
    return await bounded(new Promise<Worker>((resolve, reject) => {
      child.once("error", () => reject(new Error("Worker failed")));
      child.once("exit", () => reject(new Error("Worker exited")));
      const message = (value: unknown) => {
        if (value === null || typeof value !== "object") { reject(new Error("Worker initialization failed")); return; }
        const v = value as { type?: string; nonce?: string; ready?: boolean; port?: number; pid?: number; hash?: string; violations?: number };
        if (v.type === "quota-endpoint-request") {
          if (v.nonce !== nonce || !Number.isInteger(v.pid) || v.pid !== child.pid || v.hash !== expectedHash) { reject(new Error("Worker initialization failed")); return; }
          child.send({ type: "quota-endpoint", nonce, namespace, sourceHash: expectedHash, parentPid: process.pid, workerPid: child.pid,
            kind: quotaPort === f.port ? "direct" : "relay", host: "127.0.0.1", port: quotaPort, upstreamHost: f.host, upstreamPort: f.port });
          return;
        }
        if (v.ready !== true || v.nonce !== nonce || !Number.isInteger(v.port) || !Number.isInteger(v.pid) || v.pid !== child.pid || v.hash !== expectedHash || v.violations !== 0) { reject(new Error("Worker readiness failed")); return; }
        child.off("message", message);
        resolve({ child, port: v.port!, pid: v.pid!, expectedExit: 0,
          closeProof: () => output.split(/\r?\n/).flatMap(line => {
            try { const proof = JSON.parse(line) as CloseProof & { quotaWorkerClosed?: boolean; nonce?: string };
              return proof.quotaWorkerClosed === true && proof.nonce === nonce ? [proof] : [];
            } catch { return []; }
          }),
          secretsObserved: () => [f.password, f.hmacKey].some(secret => output.includes(secret) || errors.includes(secret)),
          diagnostics: () => ({ exitObserved, closeObserved, exitCode: child.exitCode, signalCode: child.signalCode, connected: child.connected,
            shutdownStages: output.split(/\r?\n/).flatMap(line => {
              try { const item = JSON.parse(line) as { quotaWorkerStage?: boolean; nonce?: string; stage?: number };
                return item.quotaWorkerStage === true && item.nonce === nonce && Number.isInteger(item.stage) && item.stage! >= 0 && item.stage! <= 6 ? [item.stage] : [];
              } catch { return []; }
            }),
          }),
        });
      };
      child.on("message", message);
    }), 30000);
  } catch (error) {
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = new Promise<void>(resolve => child.once("exit", () => resolve()));
      child.kill(); await bounded(stopped, 5000);
    }
    throw error;
  }
}
async function stopWorker(w: Worker) {
  // Keep every child tracked until finally has visited it, including children
  // that exited during an earlier drain attempt or before a peer failed.
  const closed = () => {
    equal(w.child.exitCode ?? -1, w.expectedExit);
    const proof = w.closeProof(); equal(proof.length, 1);
    check(proof[0]!.unexpectedParentLoss === (w.expectedExit === 1));
    equal(proof[0]!.active, 0); equal(proof[0]!.violations, 0); check(!w.secretsObserved());
  };
  if (w.child.exitCode !== null || w.child.signalCode !== null) { closed(); return; }
  const stopped = new Promise<number | null>(resolve => w.child.once("close", code => resolve(code)));
  try { w.child.send("stop"); equal((await bounded(stopped, 15000)) ?? -1, w.expectedExit); closed(); }
  finally {
    if (w.child.exitCode === null && w.child.signalCode === null) {
      w.child.kill();
      await bounded(stopped, 5000);
    }
  }
}
async function worker(file: string, namespace: string, nonce: string) {
  phase = "worker-endpoint";
  check(Boolean(process.send) && process.connected && /^[a-f0-9]{32}$/.test(nonce));
  const hash = await sourceHash();
  let onInitialization: (value: unknown) => void = () => {};
  let onEarlyDisconnect = () => {};
  let initialization: unknown;
  try {
    initialization = await bounded(new Promise<unknown>((resolve, reject) => {
      onEarlyDisconnect = () => reject(new Error("Parent disconnected before initialization"));
      onInitialization = resolve;
      process.once("disconnect", onEarlyDisconnect); process.once("message", onInitialization);
      process.send!({ type: "quota-endpoint-request", nonce, pid: process.pid, hash });
    }), 10000);
  } finally { process.off("disconnect", onEarlyDisconnect); process.off("message", onInitialization); }
  const quotaPort = endpointPort(initialization, { nonce, namespace, sourceHash: hash, parentPid: process.ppid, workerPid: process.pid });
  process.env.QUOTA_PORT = String(quotaPort);
  const f = await profile(file);
  check(namespace.startsWith(`${f.namespace}:`) && /^[a-f0-9]{32}$/.test(namespace.slice(f.namespace.length + 1)));
  check(process.env.VERIFY_ISOLATED_RUNTIME === "true" && process.env.QUOTA_NAMESPACE === namespace);
  fakeDatabaseTarget();
  const { RequestWork } = require("../src/utils/request-work") as typeof import("../src/utils/request-work");
  const { createApp } = require("../src/app") as typeof import("../src/app");
  const { startQuotaRecovery } = require("../src/security/quota-recovery") as typeof import("../src/security/quota-recovery");
  const { prisma } = require("../src/config/prisma") as typeof import("../src/config/prisma");
  const work = new RequestWork(), app = createApp(work), quota = app.locals.quotaRuntime as import("../src/security/quota-context").QuotaRuntime;
  await quota.start();
  const stopQuotaRecovery = startQuotaRecovery(quota, work);
  const server = await new Promise<Server>(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  const address = server.address(); check(address && typeof address !== "string"); noEscapes();
  let stopping = false, lostParent = false, ownDisconnect = false;
  const shutdown = (unexpectedParentLoss = false) => {
    lostParent ||= unexpectedParentLoss;
    if (stopping) return; stopping = true;
    const force = () => { quota.destroy(); server.closeAllConnections(); process.exit(1); };
    const deadline = setTimeout(force, 12000); deadline.unref();
    void (async () => {
      const stage = (value: number) => console.log(JSON.stringify({ quotaWorkerStage: true, nonce, stage: value }));
      stage(0);
      work.startDraining();
      stopQuotaRecovery();
      const response = await fetch(`http://127.0.0.1:${(address as { port: number }).port}/readyz`, { signal: AbortSignal.timeout(3000) });
      equal(response.status, 503); await response.arrayBuffer();
      stage(1);
      const denied = await fetch(`http://127.0.0.1:${(address as { port: number }).port}/api/registrations`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{", signal: AbortSignal.timeout(3000) });
      equal(denied.status, 503); await denied.arrayBuffer();
      stage(2);
      server.closeIdleConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      stage(3);
      await bounded(work.waitForIdle().promise, 10000); equal(work.activeCount, 0);
      stage(4); await quota.close(); stage(5); await prisma.$disconnect(); noEscapes(); stage(6);
      console.log(JSON.stringify({ quotaWorkerClosed: true, nonce, unexpectedParentLoss: lostParent, active: work.activeCount, violations: 0 }));
      process.exitCode = lostParent ? 1 : 0; ownDisconnect = true;
      if (process.connected) process.disconnect?.(); clearTimeout(deadline);
    })().catch(force);
  };
  process.on("message", (message: unknown) => { if (message === "stop") shutdown(); });
  process.once("disconnect", () => { if (!ownDisconnect) shutdown(true); });
  if (!process.connected) shutdown(true);
  else process.send?.({ ready: true, nonce, port: (address as { port: number }).port, pid: process.pid, hash: await sourceHash(), violations: 0 });
}
async function main(file: string, outage = false) {
  phase = "private-profile"; const f = await profile(file); await inspect(f);
  check(process.env.VERIFY_ISOLATED_RUNTIME === "true" && process.env.QUOTA_STORE === "memory" && process.env.TRUST_PROXY_HOPS === "0");
  fakeDatabaseTarget();
  const { createClient } = require("@redis/client") as typeof import("@redis/client");
  const raw: Raw = createClient({ socket: { host: f.host, port: f.port, connectTimeout: 1000, reconnectStrategy: false }, username: f.username, password: f.password, disableOfflineQueue: true, disableClientInfo: true, maintNotifications: "disabled" });
  (raw as ReturnType<typeof createClient>).on("error", () => {});
  const command = async (values: string[]) => {
    try { return await bounded(raw.sendCommand(values), 3000); }
    catch (error) { if (raw.isOpen) raw.destroy(); throw error; }
  };
  const namespace = `${f.namespace}:${randomUUID().replaceAll("-", "")}`, ownKeys = new Set<string>([`${namespace}:v2:configuration`, `${namespace}:v2:registry`, `${namespace}:v2:registry-count`]);
  const key = (policy: QuotaPolicy, identity: string) => {
    const hash = createHmac("sha256", Buffer.from(f.hmacKey, "hex")).update(policy).update("\0").update(identity).digest("hex");
    const name = `${namespace}:v2:${policy}:${hash}`; ownKeys.add(name); return name;
  };
  const count = async (policy: QuotaPolicy, identity: string) => {
    const value = await command(["GET", key(policy, identity)]);
    if (value === null) return 0;
    check(typeof value === "string" && /^(?:[a-f0-9]{32}:)?[0-9]+$/.test(value as string));
    return Number((value as string).split(":").at(-1));
  };
  const workers: Worker[] = [], proxies: FaultProxy[] = [], userIds: string[] = [], eventIds: string[] = [];
  const runId = randomUUID(), password = `Verify-${randomUUID()}!`;
  let evidencePath: string | undefined, database: typeof import("./helpers/fixture-database") | undefined;
  const result: Record<string, unknown> = { status: "running", capacityClaim: false, windowsMs: 900000, maxCounterKeys: 128, policies: {} };
  const reportFile = path.join(path.dirname(file), `shared-app-${randomUUID().replaceAll("-", "")}.json`);
  try {
    await bounded(raw.connect(), 3000);
    phase = "store-uptime";
    const { parseServerInfo } = require("../src/security/quota-adapter") as typeof import("../src/security/quota-adapter");
    const uptime = parseServerInfo(await command(["INFO", "server"])).uptimeMs;
    // No shortened test window or counter reset. A cold fixture is resumable.
    if (uptime < 900000) { result.status = "blocked"; result.remainingColdHoldMs = 900000 - uptime; process.exitCode = 2; console.log(JSON.stringify({ status: "blocked", phase, remainingColdHoldMs: 900000 - uptime })); return; }
    phase = "fixture-database";
    database = require("./helpers/fixture-database") as typeof import("./helpers/fixture-database");
    await database.verifyFixtureDatabase();
    const { prisma } = require("../src/config/prisma") as typeof import("../src/config/prisma");
    const { hashPassword } = require("../src/utils/password") as typeof import("../src/utils/password");
    const { createFixtureMfa } = require("./helpers/mfa-fixtures") as typeof import("./helpers/mfa-fixtures");
    const { uploadsRoot } = require("../src/config/uploads") as typeof import("../src/config/uploads");
    contained(uploadsRoot);
    const passwordHash = await hashPassword(password);
    async function account(label: string, student: boolean) {
      const user = await prisma.user.create({ data: { fullName: "Shared quota fixture", email: `quota-${label}-${runId}@example.com`, passwordHash, ...(student ? { studentId: `Q${label}${runId.replaceAll("-", "").slice(0, 20)}`, roles: { create: { role: { connect: { code: "GENERAL_STUDENT" } } } } } : {}) } });
      userIds.push(user.id); return user;
    }
    const finance = await account("finance", false), student = await account("student", true), outsider = await account("outsider", true);
    for (const policy of ["auth", "login", "session", "mfa", "upload", "mutation", "documents", "reports"] as const)
      for (const identity of [finance.id, student.id, outsider.id, "127.0.0.1"]) key(policy, identity);
    const codes = await createFixtureMfa(finance, runId);
    const event = await prisma.event.create({ data: { title: "Shared quota fixture", slug: `quota-a-${runId}`, status: "COMPLETED" } }); eventIds.push(event.id);
    const otherEvent = await prisma.event.create({ data: { title: "Shared quota fixture", slug: `quota-b-${runId}`, status: "COMPLETED" } }); eventIds.push(otherEvent.id);
    const membership = await prisma.eventTeamMember.create({ data: { eventId: event.id, userId: finance.id, roleCode: "FINANCIAL_CONTROLLER" } });
    const registration = await prisma.registration.create({ data: { eventId: event.id, participantId: student.id, participantName: student.fullName, studentId: student.studentId!, email: student.email, registrationCode: `QUOTA-${runId}` } });
    const proof = await prisma.paymentProof.create({ data: { registrationId: registration.id, externalChannel: "Cash", amount: 20 } });
    const evidence = Buffer.from("%PDF-1.4\nshared quota synthetic evidence\n");
    const relativePath = `supporting-documents/quota-${runId}.pdf`; evidencePath = path.join(uploadsRoot, relativePath);
    await mkdir(path.dirname(evidencePath), { recursive: true }); await writeFile(evidencePath, evidence);
    const document = await prisma.supportingDocument.create({ data: { category: "PAYMENT_PROOF", originalName: "synthetic.pdf", mimeType: "application/pdf", storedName: path.basename(evidencePath), relativePath, sizeBytes: evidence.length, paymentProofId: proof.id, uploadedById: student.id } });
    phase = "two-process-start";
    for (let i = 0; i < 2; i++) {
      if (outage) proxies.push(await faultProxy(f));
      workers.push(await startWorker(file, f, namespace, proxies[i]));
    }
    check(workers[0]!.pid !== workers[1]!.pid); result.processes = 2; result.processIds = workers.map(w => w.pid);
    let sequence = 0;
    async function hit(route: string, cookie = "", method = "GET", body?: unknown, spoof = false, workerIndex?: number): Promise<Observation> {
      const selected = sequence++;
      const w = workers[workerIndex ?? selected % 2]!;
      const response = await fetch(`http://127.0.0.1:${w.port}${route}`, { method, signal: AbortSignal.timeout(15000), headers: { Cookie: cookie, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(spoof ? { "X-User-Id": randomUUID(), "X-Account-Id": randomUUID(), "X-Forwarded-For": `192.0.2.${sequence % 200 + 1}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, retry: response.headers.get("retry-after"), cache: response.headers.get("cache-control"), bytes: Buffer.from(await response.arrayBuffer()), cookies: response.headers.getSetCookie().map(c => c.split(";")[0]).join("; ") };
    }
    for (let i = 0; i < 2; i++) equal((await hit("/readyz")).status, 200);
    phase = "real-login-mfa";
    const pending = await hit("/api/auth/event-team-login", "", "POST", { email: finance.email, password, eventLookupKey: event.slug }); equal(pending.status, 200);
    check((JSON.parse(pending.bytes.toString()) as { mfaRequired?: boolean }).mfaRequired === true);
    const verified = await hit("/api/auth/mfa/verify", pending.cookies, "POST", { code: codes.shift() }); equal(verified.status, 200); const financeCookie = verified.cookies;
    async function login(studentId: string) { const r = await hit("/api/auth/login", "", "POST", { studentId, password }); equal(r.status, 200); check(Boolean(r.cookies)); return r.cookies; }
    const studentCookie = await login(student.studentId!), outsiderCookie = await login(outsider.studentId!);
    equal((await hit("/api/auth/me", financeCookie)).status, 200);
    phase = "current-authorization";
    equal((await hit(`/api/payments/income-records?eventId=${otherEvent.id}`, financeCookie)).status, 403);
    equal((await hit(`/api/documents/${document.id}/open`, outsiderCookie)).status, 403);
    const ownerRead = await hit(`/api/documents/${document.id}/open`, studentCookie); equal(ownerRead.status, 200); check(ownerRead.bytes.equals(evidence));
    await prisma.eventTeamMember.update({ where: { id: membership.id }, data: { revokedAt: new Date() } });
    equal((await hit(`/api/payments/income-records?eventId=${event.id}`, financeCookie)).status, 403);
    equal((await hit(`/api/documents/${document.id}/open`, financeCookie)).status, 403);
    await prisma.eventTeamMember.update({ where: { id: membership.id }, data: { revokedAt: null } });
    equal((await hit(`/api/payments/income-records?eventId=${event.id}`, financeCookie)).status, 200);
    result.authorization = { crossEventDenied: true, studentOwnership: true, revokedMembershipDenied: true };
    async function exhaust(policy: QuotaPolicy, identity: string, limit: number, route: string, cookie: string, method: string, body: unknown, allowedStatus: number, exactBytes?: Buffer) {
      phase = `policy-${policy}`;
      const initial = await count(policy, identity); check(initial < limit);
      const accepted = limit - initial;
      for (let i = 0; i < accepted; i++) {
        const r = await hit(route, cookie, method, body, i % 2 === 1); equal(r.status, allowedStatus); if (exactBytes) check(r.bytes.equals(exactBytes));
      }
      equal(await count(policy, identity), limit);
      for (let i = 0; i < 4; i++) { const denied = await hit(route, cookie, method, body, true); equal(denied.status, 429); check(Number(denied.retry) > 0); }
      const ttl = Number(await command(["PTTL", key(policy, identity)])); check(ttl > 0 && ttl <= 900000);
      (result.policies as Record<string, unknown>)[policy] = { limit, initial, accepted, denied: 4, windowMs: 900000 };
    }
    await exhaust("documents", finance.id, 120, `/api/documents/${document.id}/open`, financeCookie, "GET", undefined, 200, evidence);
    equal(await prisma.auditLog.count({ where: { entityId: document.id, actorId: finance.id, action: "documents.access_authorized" } }), 119);
    await exhaust("reports", finance.id, 5, "/api/reconciliation/generate", financeCookie, "POST", { eventId: event.id }, 201);
    equal(await prisma.reconciliationReport.count({ where: { eventId: event.id } }), 5);
    await exhaust("upload", student.id, 30, `/api/payments/registrations/${registration.id}/proofs`, studentCookie, "POST", {}, 400);
    await exhaust("mutation", outsider.id, 240, "/api/registrations", outsiderCookie, "POST", {}, 400);
    phase = "login-refund";
    for (let i = 0; i < 12; i++) await login(student.studentId!);
    // A response can precede the async successful-request refund callback.
    const refundDeadline = Date.now() + 3000;
    while (await count("login", "127.0.0.1") !== 0 && Date.now() < refundDeadline) await pause(20);
    equal(await count("login", "127.0.0.1"), 0); result.successfulLoginRefunds = 12;
    await exhaust("login", "127.0.0.1", 10, "/api/auth/login", "", "POST", {}, 400);
    await exhaust("auth", "127.0.0.1", 10, "/api/auth/forgot-password", "", "POST", {}, 400);
    await exhaust("session", "127.0.0.1", 30, "/api/auth/refresh", "", "POST", undefined, 401);
    await exhaust("mfa", "127.0.0.1", 200, "/api/auth/mfa/verify", "", "POST", {}, 400);
    phase = "read-skips-after-exhaustion";
    equal((await hit("/api/auth/me", outsiderCookie)).status, 200);
    equal((await hit("/api/registrations/me", outsiderCookie)).status, 200);
    equal((await hit("/health")).status, 200); equal((await hit("/readyz")).status, 200);
    if (outage) {
      type ProtectedAction = { policy: QuotaPolicy; identity: string; route: string; cookie: string; method: string; body?: unknown };
      const actions: ProtectedAction[] = [
        { policy: "documents", identity: finance.id, route: `/api/documents/${document.id}/open`, cookie: financeCookie, method: "GET" },
        { policy: "reports", identity: finance.id, route: "/api/reconciliation/generate", cookie: financeCookie, method: "POST", body: { eventId: event.id } },
        { policy: "upload", identity: student.id, route: `/api/payments/registrations/${registration.id}/proofs`, cookie: studentCookie, method: "POST", body: {} },
        { policy: "mutation", identity: outsider.id, route: "/api/registrations", cookie: outsiderCookie, method: "POST", body: {} },
        { policy: "login", identity: "127.0.0.1", route: "/api/auth/login", cookie: "", method: "POST", body: {} },
        { policy: "auth", identity: "127.0.0.1", route: "/api/auth/forgot-password", cookie: "", method: "POST", body: {} },
        { policy: "session", identity: "127.0.0.1", route: "/api/auth/refresh", cookie: "", method: "POST" },
        { policy: "mfa", identity: "127.0.0.1", route: "/api/auth/mfa/verify", cookie: "", method: "POST", body: {} },
      ];
      async function until(predicate: () => Promise<boolean>, label: string, timeoutMs = 45000) {
        phase = label; const deadline = Date.now() + timeoutMs;
        while (!await predicate()) { if (Date.now() >= deadline) { actual = 0; expected = 1; check(false); } await pause(100); }
        check(true);
      }
      const observations = [];
      for (const partitioned of [[0], [0, 1]]) {
        phase = "outage-snapshot";
        const before = [];
        for (const action of actions) {
          const raw = await command(["GET", key(action.policy, action.identity)]);
          const expiresAt = Number(await command(["PEXPIRETIME", key(action.policy, action.identity)]));
          check(typeof raw === "string" && Number.isSafeInteger(expiresAt) && expiresAt > 0);
          before.push({ raw, expiresAt });
        }
        const reconnectsBefore = proxies.map(proxy => proxy.rejectedConnections);
        for (const index of partitioned) proxies[index]!.partition();
        for (const index of partitioned) {
          await until(async () => (await hit("/readyz", "", "GET", undefined, false, index)).status === 503, "outage-unready");
          equal((await hit("/health", "", "GET", undefined, false, index)).status, 200);
          equal((await hit("/api/auth/me", outsiderCookie, "GET", undefined, false, index)).status, 200);
          for (const action of actions) {
            const denied = await hit(action.route, action.cookie, action.method, action.body, true, index);
            equal(denied.status, 503); check(Number(denied.retry) > 0); check(denied.cache?.includes("no-store"));
            check(JSON.parse(denied.bytes.toString()).message === "Request protection is temporarily unavailable. Please retry shortly.");
          }
          // This can only come from the real recovery scheduler: protected
          // request handling never opens a replacement connection itself.
          await until(async () => proxies[index]!.rejectedConnections > reconnectsBefore[index]!, "outage-recovery-attempt", 15000);
        }
        if (partitioned.length === 1) equal((await hit("/readyz", "", "GET", undefined, false, 1)).status, 200);
        for (const index of partitioned) proxies[index]!.heal();
        for (const index of partitioned) await until(async () => (await hit("/readyz", "", "GET", undefined, false, index)).status === 200, "outage-recovered");
        phase = "outage-persisted-budgets";
        for (let i = 0; i < actions.length; i++) {
          const action = actions[i]!, previous = before[i]!;
          check(await command(["GET", key(action.policy, action.identity)]) === previous.raw);
          equal(Number(await command(["PEXPIRETIME", key(action.policy, action.identity)])), previous.expiresAt);
        }
        for (const index of [0, 1]) for (const action of actions) {
          const denied = await hit(action.route, action.cookie, action.method, action.body, true, index);
          equal(denied.status, 429); check(Number(denied.retry) > 0);
        }
        equal(await prisma.reconciliationReport.count({ where: { eventId: event.id } }), 5);
        equal(await prisma.registration.count({ where: { eventId: event.id } }), 1);
        observations.push({ partitionedInstances: partitioned.length, protectedActions: actions.length, recoveredInstances: partitioned.length, persistedCounters: actions.length });
      }
      result.outages = observations;
      phase = "parent-disconnect";
      const orphan = workers[1]!;
      check(orphan.child.connected && orphan.child.exitCode === null && orphan.child.signalCode === null);
      // A parent-initiated IPC disconnect is never counted toward ChildProcess
      // "close" (Node 24.13.1 reproduction: closes 3/4), so wait for the actual
      // exit plus both stdio pipes; closeProof then parses complete output.
      const streamClosed = (stream: NodeJS.ReadableStream | null) => new Promise<void>(resolve => {
        if (!stream || (stream as { closed?: boolean }).closed) resolve(); else stream.once("close", () => resolve());
      });
      const exited = new Promise<number | null>(resolve => orphan.child.once("exit", code => resolve(code)));
      const disconnected = Promise.all([exited, streamClosed(orphan.child.stdout), streamClosed(orphan.child.stderr)]).then(([code]) => code);
      orphan.expectedExit = 1; orphan.child.disconnect();
      equal((await bounded(disconnected, 15000)) ?? -1, 1);
      await stopWorker(orphan);
      result.parentDisconnect = { cleanDrain: true, exitCode: 1 };
    }
    phase = "drain";
    for (const w of workers) await stopWorker(w);
    noEscapes(); result.status = "passed";
  } catch (error) {
    result.status = "failed"; result.failure = { phase, checks, actual, expected };
    result.workerDiagnostics = workers.map(w => w.diagnostics()); throw error;
  } finally {
    phase = result.status === "passed" ? "cleanup" : phase;
    const cleanup = async (cleanupPhase: string, action: () => Promise<unknown>) => {
      try { await action(); }
      catch {
        result.status = "failed";
        result.cleanupFailures = Number(result.cleanupFailures ?? 0) + 1;
        // Preserve the original failure observation when cleanup also fails.
        if (!result.failure) { result.failure = { phase: cleanupPhase, checks, actual, expected }; phase = cleanupPhase; }
      }
    };
    // Visit all known children even if one drain failed or already exited.
    await Promise.all(workers.map(w => cleanup("cleanup-worker", () => stopWorker(w))));
    for (const proxy of proxies) await cleanup("cleanup-proxy", () => proxy.close());
    if (database) {
      await cleanup("cleanup-database-records", () => database!.fixturePrisma.$transaction(async tx => {
          await tx.auditLog.deleteMany({ where: { OR: [{ eventId: { in: eventIds } }, { actorId: { in: userIds } }] } });
          await tx.event.deleteMany({ where: { id: { in: eventIds } } });
          await tx.user.deleteMany({ where: { id: { in: userIds } } });
        }));
      await cleanup("cleanup-runtime-disconnect", async () => {
        const { prisma } = require("../src/config/prisma") as typeof import("../src/config/prisma");
        await prisma.$disconnect();
      });
      await cleanup("cleanup-fixture-disconnect", () => database!.disconnectFixtureDatabase());
    }
    if (evidencePath) await cleanup("cleanup-evidence", () => unlink(evidencePath!));
    if (raw.isOpen) {
      try { for (const own of ownKeys) await cleanup("cleanup-quota-key", () => command(["DEL", own])); }
      finally { if (raw.isOpen) raw.destroy(); }
    }
    if (result.failure) {
      const failure = result.failure as { phase: string; actual: number; expected: number };
      phase = failure.phase; actual = failure.actual; expected = failure.expected;
    }
    if (result.status === "failed") process.exitCode = 1;
    result.checks = checks; result.phase = phase; result.sourceHash = await sourceHash();
    result.boundary = boundary.workspaceBoundaryStatistics();
    await writeFile(reportFile, JSON.stringify(result, null, 2) + "\n", { mode: 0o600 });
  }
  check(result.status === "passed");
  console.log(JSON.stringify({ status: "passed", checks, processes: 2, policies: 8, windowsMs: 900000, capacityClaim: false }));
}

void (async () => {
  await boundary.requireVerificationWorkspace({ executionOnly: true });
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--protocol-self-test") protocolSelfTest();
  else if (args.length === 4 && args[0] === "--worker") await worker(args[1]!, args[2]!, args[3]!);
  else { check((args.length === 2 || (args.length === 3 && args[2] === "--outage")) && args[0] === "--profile"); await main(contained(args[1]!), args.length === 3); }
})().catch(() => {
  // Never include raw errors, private profile values, response bodies, cookies,
  // passwords or ORM diagnostics. Numeric observations identify the failed gate.
  console.error(JSON.stringify({ status: "failed", phase, checks, actual, expected }));
  process.exitCode = 1;
  if (process.connected) process.disconnect?.();
});
