import { createHash, createHmac, randomBytes } from "node:crypto";
import { fork, execFile, type ChildProcess } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { createServer as createProxy, createConnection, type Socket } from "node:net";
import type { Server } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import express, { type ErrorRequestHandler, type Request, type Response } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { createClient } from "@redis/client";
import { RedisStore, type RedisReply } from "rate-limit-redis";
import { SharedQuotaAdapter, QuotaUnavailable, quotaPolicies, parseServerInfo, validateCounterReply, type SharedQuotaConfig, type QuotaPolicy } from "../src/security/quota-adapter";
import { bindRequestWork, RequestWork } from "../src/utils/request-work";
import { withQuotaRequestWork } from "../src/utils/quota-request-work";

// This verifier imports no application, dotenv, ORM or database configuration.
// Credentials are accepted only through the ACL-checked, explicit fake profile.
const root = path.resolve(__dirname, "../..");
const image = "sha256:48332870af354a799964c0012ae1194a0bf2bf894eb508f945810596dc2d8d11";
const exec = promisify(execFile);
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const sourceFiles = ["backend/src/security/quota-adapter.ts", "backend/src/security/quota-scripts.ts", "backend/src/utils/quota-request-work.ts", "backend/src/utils/request-work.ts", "backend/scripts/verify-scalability-quotas.ts"];
type Fixture = SharedQuotaConfig & { container: string; image: string; network: string; nativeDirectory: string };
type JsonRecord = Record<string, unknown>;
interface RawClient { readonly isOpen: boolean; readonly isReady: boolean; connect(): Promise<unknown>; sendCommand(command: string[]): Promise<unknown>; destroy(): void }
type Worker = { child: ChildProcess; port: number; pid: number };
type Observation = { status: number; retryAfter: string | null; policy: QuotaPolicy; identity: string };
class VerificationFailure extends Error {}
let checks = 0, phase = "arguments";
let failureObservation: JsonRecord | undefined;
const check = (condition: unknown, label: string) => { if (!condition) throw new VerificationFailure(label); checks++; };
const unavailable: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  if (!(error instanceof QuotaUnavailable)) { next(error); return; }
  response.setHeader("Retry-After", "1"); response.status(503).json({ message: error.message });
};
const accountKey = (_request: Request, response: Response): string => response.locals.fixtureIdentity as string;
async function hashes() {
  return Object.fromEntries(await Promise.all(sourceFiles.map(async name => [name, createHash("sha256").update(await readFile(path.join(root, name))).digest("hex")])));
}
async function bounded<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([promise, new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new VerificationFailure(label)), ms); })]); }
  finally { clearTimeout(timer); }
}
async function profile(file: string): Promise<Fixture> {
  // Native import avoids CJS rewriting of this reviewed ESM helper. Importing it
  // does not invoke provisioning; its CLI path is guarded by import.meta.url.
  const nativeImport: (url: string) => Promise<{ privateConfigurationFile(value: string): Promise<string> }> = new Function("url", "return import(url)") as (url: string) => Promise<{ privateConfigurationFile(value: string): Promise<string> }>;
  const { privateConfigurationFile } = await nativeImport(pathToFileURL(path.join(root, "scripts/scalability/provision-local-database.mjs")).href);
  const resolved = await privateConfigurationFile(file);
  const value: unknown = JSON.parse(await readFile(resolved, "utf8"));
  check(typeof value === "object" && value !== null && !Array.isArray(value), "Private fixture must be an object");
  const f = value as JsonRecord;
  const pressure = f.port === 17433 && f.namespace === "quota-pressure-56c7d5ea787f407f8ea8a35e29698bd3" && f.container === "mu-scale-quota-pressure-e5275acd218a45e78c6bb78969aac6ce";
  const original = f.port === 17432 && f.namespace === "quota-prototype-20261012-5085574c0665" && f.container === "mu-scale-quota-dbfbb11a30c94526a8e407016ed850b9";
  check(f.host === "127.0.0.1" && (pressure || original) && f.image === image, "Only the two reviewed exact loopback quota fixtures are permitted");
  check(typeof f.username === "string" && typeof f.password === "string" && typeof f.hmacKey === "string" && typeof f.network === "string" && typeof f.nativeDirectory === "string", "Complete explicit private fixture required");
  return { host: "127.0.0.1", port: f.port as number, username: f.username as string, password: f.password as string, hmacKey: f.hmacKey as string, namespace: f.namespace as string, maxCounterKeys: 128, container: f.container as string, image, network: f.network as string, nativeDirectory: f.nativeDirectory as string };
}
async function docker(args: string[]) { return exec("wsl.exe", ["-d", "Ubuntu-24.04", "-u", "root", "--", "docker", ...args], { windowsHide: true, timeout: 15000, maxBuffer: 100000 }); }
async function inspect(f: Fixture) {
  const values: unknown = JSON.parse((await docker(["inspect", f.container])).stdout);
  check(Array.isArray(values) && values.length === 1, "One exact owned fixture must exist");
  const v = (values as unknown[])[0] as { Image: string; Config: { User: string; Labels: Record<string, string> }; State: { Running: boolean; OOMKilled: boolean }; HostConfig: { ReadonlyRootfs: boolean; NanoCpus: number; Memory: number; MemorySwap: number }; NetworkSettings: { Networks: Record<string, unknown>; Ports: Record<string, unknown> } };
  check(v.Image === image && v.Config.Labels[f.port === 17433 ? "mu.scale.quota.pressure" : "mu.scale.quota"] === f.namespace && v.State.Running, "Exact image and ownership label on running fixture");
  check(v.Config.User === "10001:10001" && v.HostConfig.ReadonlyRootfs && v.HostConfig.NanoCpus === 250000000 && v.HostConfig.Memory === (f.port === 17433 ? 67108864 : 134217728) && v.HostConfig.MemorySwap === v.HostConfig.Memory, "Owned fixture retains resource and UID boundaries");
  check(Object.keys(v.NetworkSettings.Networks).join() === f.network && !Object.values(v.NetworkSettings.Ports).some(Boolean) && !v.State.OOMKilled, "Private fixture has no published port or observed kernel OOM kill");
}
function openRaw(f: Fixture): RawClient {
  const client = createClient({ socket: { host: f.host, port: f.port, connectTimeout: 1000, reconnectStrategy: false }, username: f.username, password: f.password, disableOfflineQueue: true, disableClientInfo: true, maintNotifications: "disabled" });
  client.on("error", () => {}); return client;
}
function upstreamReply(value: unknown): RedisReply {
  const scalar = (item: unknown) => { if (typeof item === "string" || typeof item === "number" || typeof item === "boolean") return item; throw new VerificationFailure("Unexpected maintained-store baseline reply"); };
  return Array.isArray(value) ? value.map(scalar) : scalar(value);
}
function digest(f: Fixture, policy: QuotaPolicy, identity: string) { return createHmac("sha256", Buffer.from(f.hmacKey, "hex")).update(policy).update("\0").update(identity).digest("hex"); }
function counter(f: Fixture, namespace: string, policy: QuotaPolicy, identity: string) { return `${namespace}:v2:${policy}:${digest(f, policy, identity)}`; }
function registry(namespace: string) { return `${namespace}:v2:registry`; }
function registryCount(namespace: string) { return `${namespace}:v2:registry-count`; }
function fresh(f: Fixture) { return `${f.namespace}:${randomBytes(16).toString("hex")}`; }

function application(f: Fixture, namespace: string, windowMs: number, mode: "account" | "ip" = "account", config: Partial<SharedQuotaConfig> = {}) {
  const adapter = new SharedQuotaAdapter({ ...f, namespace, ...config });
  const work = new RequestWork(), app = express(); app.disable("x-powered-by"); app.set("trust proxy", config.trustedProxyHops || false); app.use(bindRequestWork(work));
  for (const policy of quotaPolicies) {
    const limiter = rateLimit({ windowMs, limit: 3, skipSuccessfulRequests: policy === "login", store: adapter.createStore(policy, windowMs, policy === "login"), standardHeaders: "draft-7", legacyHeaders: false, ...(mode === "account" ? { keyGenerator: accountKey } : {}) });
    app.get(`/${policy}/:identity`, (_request, response, next) => { response.locals.fixtureIdentity = _request.params.identity; next(); }, withQuotaRequestWork(limiter), (request, response) => { response.sendStatus(policy === "login" && request.query.success !== "1" ? 401 : 200); });
  }
  app.use(unavailable);
  return { adapter, work, app, namespace, windowMs, server: undefined as Server | undefined, port: 0 };
}
type Application = ReturnType<typeof application>;
async function listen(a: Application) {
  await a.adapter.start();
  a.server = await new Promise<Server>(resolve => { const s = a.app.listen(0, "127.0.0.1", () => resolve(s)); });
  const address = a.server.address(); if (!address || typeof address === "string") throw new VerificationFailure("Loopback HTTP address missing"); a.port = address.port;
}
async function closeApplication(a: Application) {
  if (a.server) { a.server.closeAllConnections(); await new Promise<void>(resolve => a.server!.close(() => resolve())); }
  await bounded(a.work.waitForIdle().promise, 3000, "Quota request work did not settle"); await a.adapter.close();
}
async function hit(port: number, policy: QuotaPolicy, identity: string, success = false, headers?: Record<string, string>): Promise<Observation> {
  const response = await fetch(`http://127.0.0.1:${port}/${policy}/${identity}${success ? "?success=1" : ""}`, { signal: AbortSignal.timeout(10000), ...(headers ? { headers } : {}) }); await response.arrayBuffer();
  return { status: response.status, retryAfter: response.headers.get("retry-after"), policy, identity };
}
function safeEnvironment(): NodeJS.ProcessEnv {
  const selected = new Set(["PATH", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "USERPROFILE", "PROGRAMFILES", "PROGRAMFILES(X86)", "SYSTEMDRIVE"]);
  return Object.fromEntries(Object.entries(process.env).filter(([key, value]) => selected.has(key.toUpperCase()) && value !== undefined));
}
async function startWorker(file: string, namespace: string, windowMs: number, expectedHashes: Record<string, unknown>): Promise<Worker> {
  const child = fork(__filename, ["--worker", file, namespace, String(windowMs)], { cwd: root, env: safeEnvironment(), windowsHide: true, stdio: ["ignore", "ignore", "ignore", "ipc"] });
  try {
    return await bounded(new Promise<Worker>((resolve, reject) => {
      child.once("error", () => reject(new VerificationFailure("Quota worker process failed")));
      child.once("exit", () => reject(new VerificationFailure("Quota worker exited before readiness")));
      child.on("message", (value: unknown) => {
        const message = value as { ready?: boolean; port?: number; pid?: number; hashes?: Record<string, unknown> };
        if (!message.ready || typeof message.port !== "number" || typeof message.pid !== "number" || JSON.stringify(message.hashes) !== JSON.stringify(expectedHashes)) { reject(new VerificationFailure("Quota worker readiness or current source identity differs")); return; }
        resolve({ child, port: message.port, pid: message.pid });
      });
    }), 20000, "Quota worker startup exceeded bounded deadline");
  } catch (error) { child.kill(); throw error; }
}
async function stopWorker(w: Worker) {
  if (w.child.exitCode !== null) return;
  const stopped = new Promise<void>(resolve => w.child.once("exit", () => resolve()));
  w.child.send("stop"); try { await bounded(stopped, 5000, "Quota child did not drain"); } finally { if (w.child.exitCode === null) w.child.kill(); }
}

async function workerMain(args: string[]) {
  const [file, namespace, window] = args;
  if (!file || !namespace || !window || !/^[1-9][0-9]{2,5}$/.test(window)) throw new VerificationFailure("Explicit worker inputs required");
  const f = await profile(file); check(namespace.startsWith(f.namespace + ":") && /^[a-f0-9]{32}$/.test(namespace.slice(f.namespace.length + 1)), "Worker must use a new isolated namespace");
  const a = application(f, namespace, Number(window)); await listen(a);
  process.send?.({ ready: true, port: a.port, pid: process.pid, hashes: await hashes() });
  process.on("message", (message: unknown) => { if (message === "stop") void closeApplication(a).then(() => process.disconnect?.()).catch(() => { a.adapter.destroy(); process.exitCode = 1; process.disconnect?.(); }); });
}

async function main(args: string[]) {
  check(args.length >= 2 && args.length <= 4, "Usage: --profile ignored-private-file.json [--pressure] [--restart-owned-pressure]");
  const flags = args.slice(2);
  check(args[0] === "--profile" && typeof args[1] === "string" && flags.every(flag => ["--pressure", "--restart-owned-pressure"].includes(flag)) && new Set(flags).size === flags.length, "Explicit quota fixture profile required");
  const file = args[1]!, restart = flags.includes("--restart-owned-pressure"), pressure = flags.includes("--pressure");
  phase = "private-profile"; const f = await profile(file); check((!restart && !pressure) || f.port === 17433, "Only the exact pressure fixture permits restart or memory pressure"); await inspect(f);
  const initialHashes = await hashes(), report: JsonRecord = { status: "starting", startedAt: new Date().toISOString(), sourceHashes: initialHashes, capacityClaim: false, restartedOwnedPressure: restart, actualMemoryPressure: pressure };
  const raw = openRaw(f), apps: Application[] = [], workers: Worker[] = [], cleanup = new Set<string>();
  const own = (namespace: string, policy?: QuotaPolicy, identity?: string) => { cleanup.add(`${namespace}:v2:configuration`); cleanup.add(registry(namespace)); cleanup.add(registryCount(namespace)); if (policy && identity) cleanup.add(counter(f, namespace, policy, identity)); };
  const create = (windowMs = 3000, mode: "account" | "ip" = "account", config: Partial<SharedQuotaConfig> = {}) => { const a = application(f, fresh(f), windowMs, mode, config); apps.push(a); own(a.namespace); return a; };
  try {
    await bounded(raw.connect(), 3000, "Private quota protocol unavailable");
    while (parseServerInfo(await raw.sendCommand(["INFO", "server"])).uptimeMs < 10000) await pause(200);
    phase = "reply-guards";
    for (const malformed of [null, [], [0, 1], [-1, 1], [1.5, 1], [2147483648, 1], [1, -1], [1, 0], [1, 3001], ["1", 2], [1, 2, "extra"]]) { let denied = false; try { validateCounterReply(malformed, 3000); } catch (error) { denied = error instanceof QuotaUnavailable; } check(denied, "Malformed reply must deny"); }
    phase = "trust-proxy-configuration";
    for (const trustedProxyHops of [-1, 11, 1.5, NaN]) {
      let denied = false; try { new SharedQuotaAdapter({ ...f, trustedProxyHops }); } catch (error) { denied = error instanceof TypeError; }
      check(denied, "Trusted proxy hops must be a bounded integer");
    }
    const socketKeyed = create(3000, "ip"), mismatch = application(f, socketKeyed.namespace, 3000, "ip", { trustedProxyHops: 1 }); apps.push(mismatch);
    await listen(socketKeyed);
    let proxyMismatchDenied = false; try { await mismatch.adapter.start(); } catch (error) { proxyMismatchDenied = error instanceof QuotaUnavailable && error.reason === "configuration-mismatch"; }
    check(proxyMismatchDenied, "Same-namespace replicas must reject different trusted proxy interpretation");
    await closeApplication(socketKeyed); await closeApplication(mismatch);
    const forwardedKeyed = create(3000, "ip", { trustedProxyHops: 1 }), forwardedSame = application(f, forwardedKeyed.namespace, 3000, "ip", { trustedProxyHops: 1 }); apps.push(forwardedSame);
    await listen(forwardedKeyed); await listen(forwardedSame);
    own(forwardedKeyed.namespace, "auth", "198.51.100.42");
    const proxyStatuses: number[] = [];
    for (let i = 0; i < 4; i++) for (const a of [forwardedKeyed, forwardedSame]) proxyStatuses.push((await hit(a.port, "auth", "fixed-proxied-user", false, { "X-Forwarded-For": "198.51.100.42" })).status);
    check(proxyStatuses.filter(status => status === 200).length === 3 && proxyStatuses.filter(status => status === 429).length === 5, "Identical trusted ingress interpretation must share exactly one IP budget");
    report.trustedProxy = { mismatchDenied: proxyMismatchDenied, configuredBudget: 3, accepted: 3, exhausted: 5, trustedProxyHops: 1 };
    await closeApplication(forwardedKeyed); await closeApplication(forwardedSame);
    phase = "cross-process-cap";
    const namespace = fresh(f), windowMs = 10000; own(namespace);
    const starts = await Promise.allSettled([startWorker(file, namespace, windowMs, initialHashes), startWorker(file, namespace, windowMs, initialHashes)]);
    for (const result of starts) if (result.status === "fulfilled") workers.push(result.value);
    check(starts.every(result => result.status === "fulfilled"), "Both quota replicas must start under the same current source");
    const pair = starts.map(result => { if (result.status !== "fulfilled") throw result.reason; return result.value; });
    check(pair[0]!.pid !== pair[1]!.pid, "HTTP quota replicas must be independent processes");
    const replies: Observation[] = [];
    for (let batch = 0; batch < 8; batch++) replies.push(...await Promise.all(Array.from({ length: 32 }, (_value, j) => { const i = batch * 32 + j, policy = quotaPolicies[i % 8]!, identity = `fake-${i}`; own(namespace, policy, identity); return hit(pair[i % 2]!.port, policy, identity); })));
    const accepted = replies.filter(r => r.status === 200 || r.status === 401), denied = replies.filter(r => r.status === 503);
    check(accepted.length === 128 && denied.length === 128 && denied.every(r => r.retryAfter === "1"), "Two processes must jointly admit exactly128 of256 identity-policy pairs");
    check(await raw.sendCommand(["GET", registryCount(namespace)]) === "128" && await raw.sendCommand(["ZCARD", registry(namespace)]) === 129, "One registry must bound all eight policies");
    const login = accepted.filter(r => r.policy === "login")[1]!;
    check((await hit(pair[0]!.port, "login", login.identity, true)).status === 200, "Known successful login must refund at full cap");
    await pause(30); check((await raw.sendCommand(["GET", counter(f, namespace, "login", login.identity)]))?.toString().endsWith(":1") && await raw.sendCommand(["GET", registryCount(namespace)]) === "128", "Successful refund must retain the live registry slot");
    for (const policy of quotaPolicies) {
      const known = accepted.find(r => r.policy === policy); check(known !== undefined, "Every policy must admit a live counter");
      await hit(pair[0]!.port, policy, known!.identity); await hit(pair[1]!.port, policy, known!.identity);
      check((await hit(pair[0]!.port, policy, known!.identity)).status === 429, "Known exhausted identities must stay429 at full cardinality");
      own(namespace, policy, "fresh-denied"); const response = await hit(pair[1]!.port, policy, "fresh-denied"); check(response.status === 503 && response.retryAfter === "1", "All new creation paths must return503 at full cardinality");
    }
    report.crossProcess = { policies: 8, attempts: 256, accepted: accepted.length, unavailable: denied.length };
    phase = "bounded-expiry"; await pause(windowMs + 50);
    own(namespace, "auth", "after-expiry-0"); check((await hit(pair[0]!.port, "auth", "after-expiry-0")).status === 200, "Expired reservations must reclaim capacity");
    check(await raw.sendCommand(["GET", registryCount(namespace)]) === "97", "First increment must prune bounded32 old slots");
    for (let i = 1; i < 4; i++) { const identity = `after-expiry-${i}`; own(namespace, "auth", identity); check((await hit(pair[i % 2]!.port, "auth", identity)).status === 200, "Subsequent bounded pruning must admit"); }
    check(await raw.sendCommand(["GET", registryCount(namespace)]) === "4", "Four bounded batches must reclaim the128 old slots");
    await Promise.all(pair.map(stopWorker));
    phase = "default-ip-generator";
    const ip = create(3000, "ip"); await listen(ip); own(ip.namespace, "auth", "127.0.0.1");
    check((await hit(ip.port, "auth", "ignored-a")).status === 200 && (await hit(ip.port, "auth", "ignored-b")).status === 200, "Default IP generator must share the socket identity across fake paths");
    check(await raw.sendCommand(["GET", counter(f, ip.namespace, "auth", "127.0.0.1")]) === "2", "HMAC must occur inside Store after the default IP key generator");
    const validationCodes: string[] = [], originalConsoleError = console.error;
    console.error = (value: unknown) => { const code = typeof value === "object" && value !== null && "code" in value ? (value as { code?: unknown }).code : undefined; if (typeof code === "string" && /^ERR_ERL_[A-Z_]+$/.test(code)) validationCodes.push(code); };
    try {
      // The installed default validates and reports unexpected proxy headers;
      // it does not treat the header as an authenticated alternate IP identity.
      const unexpected = create(3000, "ip"); await listen(unexpected); own(unexpected.namespace, "auth", "127.0.0.1");
      for (let i = 0; i < 4; i++) check((await hit(unexpected.port, "auth", `ignored-${i}`, false, { "X-Forwarded-For": `192.0.2.${i + 1}` })).status === (i < 3 ? 200 : 429), "Forged forwarding headers must not mint alternate IP quotas");
      check(validationCodes.includes("ERR_ERL_UNEXPECTED_X_FORWARDED_FOR"), "Default unexpected-forwarding-header validator must remain active"); await closeApplication(unexpected);
      const permissive = create(3000, "ip"); permissive.app.set("trust proxy", true); await listen(permissive); own(permissive.namespace, "auth", "192.0.2.99");
      await hit(permissive.port, "auth", "ignored", false, { "X-Forwarded-For": "192.0.2.99" });
      check(validationCodes.includes("ERR_ERL_PERMISSIVE_TRUST_PROXY"), "Default permissive-trust-proxy validator must remain active"); await closeApplication(permissive);
    } finally { console.error = originalConsoleError; }
    const ipv6 = create(3000, "ip"); ipv6.app.set("trust proxy", "loopback"); await listen(ipv6);
    const addressOne = "2001:db8:1234:56ff::1", addressTwo = "2001:db8:1234:5600::2", normalized = ipKeyGenerator(addressOne);
    check(normalized === ipKeyGenerator(addressTwo) && normalized.endsWith("/56"), "Default IPv6 subnet must normalize both addresses to the same56-bit identity"); own(ipv6.namespace, "auth", normalized);
    for (let i = 0; i < 4; i++) check((await hit(ipv6.port, "auth", `ipv6-${i}`, false, { "X-Forwarded-For": i % 2 ? addressOne : addressTwo })).status === (i < 3 ? 200 : 429), "Trusted fixture proxy IPv6 variants must share one default subnet budget");
    check(await raw.sendCommand(["GET", counter(f, ipv6.namespace, "auth", normalized)]) === "4", "Store must HMAC the normalized IPv6 subnet rather than raw header text"); await closeApplication(ipv6);
    report.ipBoundary = { normalizedSubnetBits: 56, unexpectedHeaderValidator: true, permissiveProxyValidator: true, hmacInsideStore: true };
    await closeApplication(ip);
    phase = "corrupt-state";
    const corruptions = ["missing-registry", "missing-count", "registry-ttl", "count-ttl", "noncanonical-count", "count-mismatch", "counter-without-member", "expiry-mismatch", "no-counter-ttl", "excessive-counter-ttl", "noncanonical-counter", "noncanonical-lease"];
    for (const kind of corruptions) {
      const a = create(), policy: QuotaPolicy = kind === "noncanonical-lease" ? "login" : "auth", identity = "fake-known"; own(a.namespace, policy, identity); await listen(a); await hit(a.port, policy, identity);
      const key = counter(f, a.namespace, policy, identity), member = `${policy}:${digest(f, policy, identity)}`;
      if (kind === "missing-registry") await raw.sendCommand(["DEL", registry(a.namespace)]);
      if (kind === "missing-count") await raw.sendCommand(["DEL", registryCount(a.namespace)]);
      if (kind === "registry-ttl") await raw.sendCommand(["PEXPIRE", registry(a.namespace), "1000"]);
      if (kind === "count-ttl") await raw.sendCommand(["PEXPIRE", registryCount(a.namespace), "1000"]);
      if (kind === "noncanonical-count") await raw.sendCommand(["SET", registryCount(a.namespace), "01"]);
      if (kind === "count-mismatch") await raw.sendCommand(["SET", registryCount(a.namespace), "2"]);
      if (kind === "counter-without-member") { await raw.sendCommand(["ZREM", registry(a.namespace), member]); await raw.sendCommand(["SET", registryCount(a.namespace), "0"]); }
      if (kind === "expiry-mismatch") await raw.sendCommand(["ZADD", registry(a.namespace), String(Number(await raw.sendCommand(["PEXPIRETIME", key])) + 1), member]);
      if (kind === "no-counter-ttl") await raw.sendCommand(["SET", key, "1"]);
      if (kind === "excessive-counter-ttl") await raw.sendCommand(["PEXPIRE", key, "10000"]);
      if (kind === "noncanonical-counter") await raw.sendCommand(["SET", key, "01", "KEEPTTL"]);
      if (kind === "noncanonical-lease") await raw.sendCommand(["SET", key, "a".repeat(32) + ":01", "KEEPTTL"]);
      const before = await raw.sendCommand(["GET", key]), response = await hit(a.port, policy, identity);
      check(response.status === 503 && response.retryAfter === "1" && a.adapter.state === "failed", "Corrupt registry/count/TTL must fail closed over real HTTP");
      check(await raw.sendCommand(["GET", key]) === before, "Corruption must never reset the synthetic counter"); await closeApplication(a);
    }
    report.corruptionCases = corruptions.length;
    phase = "delayed-generation-refund";
    const refundObservations: JsonRecord[] = [];
    for (const mode of ["upstream", "typed"]) {
      const raceNamespace = fresh(f); own(raceNamespace); let shouldHold = false, release = () => {}, signalHeld = () => {};
      const held = new Promise<void>(resolve => { signalHeld = resolve; });
      const raceSockets = new Set<Socket>(), raceServers: Server[] = [], raceClients: RawClient[] = [];
      let proxy: ReturnType<typeof createProxy> | undefined;
      let oldPort = 0, newPort = 0, key = "";
      try {
        if (mode === "upstream") {
          const old = openRaw(f), freshClient = openRaw(f); raceClients.push(old, freshClient); await old.connect(); await freshClient.connect();
          const oldStore = new RedisStore({ prefix: raceNamespace + ":baseline:", sendCommand: async (...command) => {
            const reply = await old.sendCommand(command);
            if (shouldHold && command[0] === "EVALSHA" && command.length === 5) { shouldHold = false; await new Promise<void>(resolve => { release = resolve; signalHeld(); }); }
            return upstreamReply(reply);
          } });
          const freshStore = new RedisStore({ prefix: raceNamespace + ":baseline:", sendCommand: async (...command) => upstreamReply(await freshClient.sendCommand(command)) });
          for (const store of [oldStore, freshStore]) {
            const work = new RequestWork(), baseline = express(); baseline.use(bindRequestWork(work));
            baseline.get("/login/:identity", (request, response, next) => { response.locals.fixtureIdentity = request.params.identity; next(); }, withQuotaRequestWork(rateLimit({ windowMs: 500, limit: 3, skipSuccessfulRequests: true, keyGenerator: accountKey, store })), (request, response) => response.sendStatus(request.query.success === "1" ? 200 : 401));
            const server = await new Promise<Server>(resolve => { const s = baseline.listen(0, "127.0.0.1", () => resolve(s)); }); raceServers.push(server);
            const address = server.address(); check(address !== null && typeof address !== "string", "Refund baseline loopback address required");
            if (!oldPort) oldPort = (address as { port: number }).port; else newPort = (address as { port: number }).port;
          }
          await Promise.all([oldStore.incrementScriptSha, oldStore.getScriptSha, freshStore.incrementScriptSha, freshStore.getScriptSha]);
          key = raceNamespace + ":baseline:fake-user"; cleanup.add(key);
        } else {
          proxy = createProxy(incoming => {
            raceSockets.add(incoming); const outgoing = createConnection({ host: f.host, port: f.port }); raceSockets.add(outgoing); incoming.pipe(outgoing);
            outgoing.on("data", chunk => { if (shouldHold) { shouldHold = false; outgoing.pause(); release = () => { incoming.write(chunk); outgoing.resume(); }; signalHeld(); return; } incoming.write(chunk); });
            for (const socket of [incoming, outgoing]) { socket.on("error", () => {}); socket.on("close", () => { raceSockets.delete(socket); incoming.destroy(); outgoing.destroy(); }); }
          });
          await new Promise<void>(resolve => proxy!.listen(0, "127.0.0.1", resolve)); const address = proxy.address(); check(address !== null && typeof address !== "string", "Refund race loopback proxy address required");
          const old = application(f, raceNamespace, 500, "account", { port: (address as { port: number }).port }), current = application(f, raceNamespace, 500); apps.push(old, current); own(raceNamespace, "login", "fake-user");
          await listen(old); await listen(current); oldPort = old.port; newPort = current.port; key = counter(f, raceNamespace, "login", "fake-user");
        }
        check((await hit(newPort, "login", "fake-user")).status === 401, "Initial login failure must consume its old window");
        await bounded((async () => { for (;;) { const ttl = Number(await raw.sendCommand(["PTTL", key])); if (ttl > 0 && ttl < 150) return; await pause(5); } })(), 2000, "Refund race initial expiry barrier");
        shouldHold = true; const oldResponse = hit(oldPort, "login", "fake-user", true); await bounded(held, 2000, "Old increment reply must be held");
        await bounded((async () => { while (await raw.sendCommand(["PTTL", key]) !== -2) await pause(5); })(), 2000, "Old generation must actually expire");
        check((await hit(newPort, "login", "fake-user")).status === 401, "Replacement failed login must start a new window");
        const count = (value: unknown) => typeof value === "string" ? Number(mode === "typed" ? value.split(":")[1] : value) : NaN;
        check(count(await raw.sendCommand(["GET", key])) === 1, "Replacement generation starts at one");
        release(); check((await oldResponse).status === 200, "Delayed successful old request must complete"); await pause(30);
        const replacementCount = count(await raw.sendCommand(["GET", key]));
        check(replacementCount === (mode === "upstream" ? 0 : 1), "Typed generation must prevent old success from refunding replacement");
        const statuses: number[] = []; for (let i = 0; i < 3; i++) statuses.push((await hit(newPort, "login", "fake-user")).status);
        const acceptedFailures = 1 + statuses.filter(status => status === 401).length;
        check(acceptedFailures === (mode === "upstream" ? 4 : 3), "Negative control must reproduce four failures while typed generation permits only three");
        if (mode === "typed") check(statuses[2] === 429, "Typed replacement fourth failure must deny");
        refundObservations.push({ mode, replacementCount, acceptedFailures, budget: 3 });
      } finally {
        release(); for (const socket of raceSockets) socket.destroy();
        for (const server of raceServers) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
        if (proxy) await new Promise<void>(resolve => proxy!.close(() => resolve()));
        for (const client of raceClients) if (client.isOpen) client.destroy();
      }
    }
    report.generationRefund = refundObservations;
    phase = "partial-reservation";
    for (const stage of ["count-only", "orphan-member"]) {
      const a = create(500), identity = "fake-partial", member = `auth:${digest(f, "auth", identity)}`; own(a.namespace, "auth", identity); await listen(a);
      const injected = `redis.call('INCR',KEYS[1]); ${stage === "orphan-member" ? "local t=redis.call('TIME'); redis.call('ZADD',KEYS[2],tonumber(t[1])*1000+math.floor(tonumber(t[2])/1000)+500,ARGV[1]);" : ""} return redis.error_reply('INJECTED_POST_RESERVATION_FAILURE')`;
      const sha = await raw.sendCommand(["SCRIPT", "LOAD", injected]); let failed = false;
      try { await raw.sendCommand(["EVALSHA", String(sha), "2", registryCount(a.namespace), registry(a.namespace), member]); } catch { failed = true; }
      check(failed && await raw.sendCommand(["GET", counter(f, a.namespace, "auth", identity)]) === null, "Injected post-write error must retain reservation without a counter");
      check((await hit(a.port, "auth", identity)).status === 503, "Both partial reservation states must deny");
      if (stage === "orphan-member") { await pause(550); await a.adapter.start(); check((await hit(a.port, "auth", identity)).status === 200, "Complete orphan reservation reclaims only after actual expiry"); }
      else { await pause(550); let failedStart = false; try { await a.adapter.start(); } catch { failedStart = true; } check(failedStart, "Count-only partial failure requires repair rather than a fresh quota"); }
      await closeApplication(a);
    }
    report.partialFailure = "Explicit post-write error injection; not an actual partial OOM";
    phase = "timeout-backpressure";
    let stall = false; const sockets = new Set<Socket>();
    const proxy = createProxy(incoming => {
      sockets.add(incoming); const outgoing = createConnection({ host: f.host, port: f.port }); sockets.add(outgoing); incoming.pipe(outgoing);
      outgoing.on("data", chunk => { if (stall) { outgoing.pause(); return; } if (!incoming.write(chunk)) outgoing.pause(); }); incoming.on("drain", () => { if (!stall) outgoing.resume(); });
      for (const s of [incoming, outgoing]) { s.on("error", () => {}); s.on("close", () => { sockets.delete(s); incoming.destroy(); outgoing.destroy(); }); }
    });
    try {
      await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve)); const address = proxy.address(); check(address !== null && typeof address !== "string", "Bounded loopback proxy address required");
      for (const maxInFlight of [1, 4]) {
        const stalled = create(5000, "account", { port: (address as { port: number }).port, maxInFlight, commandMs: 250 }); await listen(stalled); stall = true;
        check(stalled.adapter.isReady, "Every valid command bound must start all eight policies");
        for (let i = 0; i < 32; i++) own(stalled.namespace, "auth", `stalled-${i}`);
        const began = performance.now(), responses = await Promise.all(Array.from({ length: 32 }, (_value, i) => hit(stalled.port, "auth", `stalled-${i}`))), elapsedMs = performance.now() - began;
        check(responses.every(r => r.status === 503 && r.retryAfter === "1"), "Stalled or busy shared requests must deny without fallback");
        check(stalled.adapter.metrics.highWater === maxInFlight && stalled.adapter.metrics.inFlight === 0 && stalled.adapter.state === "failed" && elapsedMs < 3000, "Configured command bound and independent250ms deadline must settle");
        let executed = 0; for (let i = 0; i < 32; i++) if (await raw.sendCommand(["GET", counter(f, stalled.namespace, "auth", `stalled-${i}`)]) === "1") executed++;
        check(executed === maxInFlight, "Uncertain writes execute once within the configured command bound"); stall = false; await stalled.adapter.start();
        check((await hit(stalled.port, "auth", "stalled-0")).status === 200 && await raw.sendCommand(["GET", counter(f, stalled.namespace, "auth", "stalled-0")]) === "2", "Explicit reconnect retains uncertain execution rather than replaying it");
        own(stalled.namespace, "login", "refund-after-recovery");
        check((await hit(stalled.port, "login", "refund-after-recovery", true)).status === 200, "Recovered command bound permits a successful login");
        await bounded(stalled.work.waitForIdle().promise, 3000, "Recovered login refund must settle");
        check((await raw.sendCommand(["GET", counter(f, stalled.namespace, "login", "refund-after-recovery")]))?.toString().endsWith(":0"), "Recovered successful login refunds its own generation");
        check(stalled.adapter.metrics.highWater === maxInFlight && stalled.adapter.isReady, "Recovery and refunds retain the configured command bound");
        report[maxInFlight === 1 ? "singleCommandTimeout" : "timeout"] = { commands: maxInFlight, requests: 32, elapsedMs }; await closeApplication(stalled);
      }
    } finally { for (const socket of sockets) socket.destroy(); await new Promise<void>(resolve => proxy.close(() => resolve())); }
    phase = "configuration-disagreement";
    const sameNamespace = fresh(f), one = application(f, sameNamespace, 3000), same = application(f, sameNamespace, 3000); apps.push(one, same); own(sameNamespace);
    await listen(one); await listen(same);
    for (const mismatch of [application(f, sameNamespace, 3000, "account", { maxCounterKeys: 127 }), application(f, sameNamespace, 3001), application(f, sameNamespace, 3000, "ip")]) {
      apps.push(mismatch); let mismatchDenied = false; try { await mismatch.adapter.start(); } catch (error) { mismatchDenied = error instanceof QuotaUnavailable && error.reason === "configuration-mismatch"; }
      check(mismatchDenied, "HMAC-bound cap/window/key-function disagreement must deny startup"); await closeApplication(mismatch);
    }
    for (const a of [one, same]) await closeApplication(a);
    if (pressure) {
      phase = "actual-maxmemory-oom"; const a = create(30000); await listen(a); own(a.namespace, "auth", "fake-known");
      for (let i = 0; i < 3; i++) check((await hit(a.port, "auth", "fake-known")).status === 200, "Known budget must be live before pressure");
      check((await hit(a.port, "auth", "fake-known")).status === 429, "Known budget must exhaust before pressure");
      const info = (text: unknown) => { check(typeof text === "string", "Bounded server metadata must be text"); return Object.fromEntries(String(text).split("\r\n").filter(line => line && !line.startsWith("#")).map(line => { const i = line.indexOf(":"); return [line.slice(0, i), line.slice(i + 1)]; })); };
      const snapshot = async () => { const m = info(await raw.sendCommand(["INFO", "memory"])), p = info(await raw.sendCommand(["INFO", "persistence"])), s = info(await raw.sendCommand(["INFO", "stats"])); return { usedMemory: Number(m.used_memory), rss: Number(m.used_memory_rss), maxmemory: Number(m.maxmemory), policy: m.maxmemory_policy, aofBytes: Number(p.aof_current_size), aofStatus: p.aof_last_write_status, evictions: Number(s.evicted_keys) }; };
      const before = await snapshot(); check(before.maxmemory === 4194304 && before.policy === "noeviction", "Pressure requires the actual reviewed4MiB noeviction bound");
      const fill: string[] = [], prefix = a.namespace + ":pressure:", value = "x".repeat(4096); let successfulWrites = 0, oomReplies = 0, deniedByOom = false;
      try {
        for (let attempt = 0; attempt < 16 && !deniedByOom; attempt++) {
          let reached = false;
          for (let batch = 0; batch < 256 && !reached; batch++) {
            const keys = Array.from({ length: 16 }, (_value, i) => prefix + String(fill.length + i)); fill.push(...keys); for (const key of keys) cleanup.add(key);
            for (const result of await Promise.allSettled(keys.map(key => raw.sendCommand(["SET", key, value, "PX", "120000"])))) {
              if (result.status === "fulfilled") { check(result.value === "OK", "Pressure fill must be canonical successful writes"); successfulWrites++; }
              else { check(result.reason instanceof Error && /^OOM(?:\s|$)/.test(result.reason.message), "Pressure rejection must be actual Valkey OOM"); oomReplies++; reached = true; }
            }
          }
          check(reached, "Bounded synthetic fill must reach actual maxmemory OOM"); const identity = `new-under-pressure-${attempt}`; own(a.namespace, "auth", identity);
          const response = await hit(a.port, "auth", identity);
          if (response.status === 503) { check(response.retryAfter === "1" && a.adapter.state === "failed", "Actual quota OOM must fail client closed with503"); deniedByOom = true; }
          else check(response.status === 200, "Client buffer reclamation may temporarily admit a bounded small counter");
        }
        check(deniedByOom && oomReplies > 0, "A real typed quota increment must encounter actual OOM"); const atOom = await snapshot();
        check(atOom.evictions === 0 && atOom.aofStatus === "ok", "Maxmemory must not evict live quotas and AOF writes remain healthy");
        check(await raw.sendCommand(["GET", counter(f, a.namespace, "auth", "fake-known")]) === "4", "Actual OOM must retain known exhausted quota");
        const blocked = await Promise.all(Array.from({ length: 16 }, () => hit(a.port, "auth", "fake-known"))); check(blocked.every(response => response.status === 503 && response.retryAfter === "1"), "Failed typed adapter must deny sixteen later requests without fallback");
        check(fill.every(key => key.startsWith(prefix)), "Pressure cleanup must contain only exact fresh fill keys");
        for (let i = 0; i < fill.length; i += 64) await raw.sendCommand(["DEL", ...fill.slice(i, i + 64)]);
        await a.adapter.start(); check((await hit(a.port, "auth", "fake-known")).status === 429, "Explicit post-OOM recovery must preserve known exhausted budget");
        own(a.namespace, "auth", "unused-after-oom"); check((await hit(a.port, "auth", "unused-after-oom")).status === 200, "Explicit recovery may admit unused identity after own-key cleanup");
        report.pressure = { successfulWrites, oomReplies, before, atOom, afterCleanup: await snapshot() };
      } finally { if (raw.isReady) for (let i = 0; i < fill.length; i += 64) await raw.sendCommand(["DEL", ...fill.slice(i, i + 64)]).catch(() => {}); }
      await closeApplication(a);
    }
    if (restart) {
      phase = "owned-normal-restart"; const a = create(5000); await listen(a); own(a.namespace, "auth", "fake-restart"); for (let i = 0; i < 3; i++) await hit(a.port, "auth", "fake-restart");
      const before = parseServerInfo(await raw.sendCommand(["INFO", "server"])); await inspect(f);
      const restartBegan = performance.now(), beforeExpiryMs = await raw.sendCommand(["PTTL", counter(f, a.namespace, "auth", "fake-restart")]);
      // Restart only the exact already-validated labelled fixture. The relay
      // destination is refreshed through the retained reviewed helper.
      await docker(["restart", "--time", "3", f.container]);
      // Docker may retain the address, but reconnect the explicit loopback
      // transport only after its existing reviewed pressure helper refreshes.
      const relayHelper = path.join(root, ".cache/scalability/quota-prototype-20261012-5085574c0665/refresh-pressure.py").replaceAll("\\", "/").replace(/^([A-Za-z]):/, (_match, drive: string) => `/mnt/${drive.toLowerCase()}`);
      await exec("wsl.exe", ["-d", "Ubuntu-24.04", "-u", "root", "--", "python3", relayHelper], { windowsHide: true, timeout: 5000, maxBuffer: 1000 });
      if (raw.isOpen) raw.destroy(); const restored = openRaw(f);
      try {
        const deadline = Date.now() + 3000; let ready = false;
        while (Date.now() < deadline && !ready) { try { if (!restored.isOpen) await restored.connect(); await restored.sendCommand(["PING"]); ready = true; } catch { if (restored.isOpen) restored.destroy(); await pause(50); } }
        check(ready, "Owned restart protocol must become available within a bounded deadline"); const after = parseServerInfo(await restored.sendCommand(["INFO", "server"]));
        const counterRetained = await restored.sendCommand(["GET", counter(f, a.namespace, "auth", "fake-restart")]) === "3", registryRetained = await restored.sendCommand(["GET", registryCount(a.namespace)]) === "1";
        failureObservation = { elapsedMs: performance.now() - restartBegan, beforeExpiryMs, afterExpiryMs: await restored.sendCommand(["PTTL", counter(f, a.namespace, "auth", "fake-restart")]), changedRunId: after.runId !== before.runId, counterRetained, registryRetained };
        check(after.runId !== before.runId && counterRetained && registryRetained, "Normal AOF restart must retain actual quota and registry");
        const cold = application(f, a.namespace, 5000); apps.push(cold); let deniedCold = false; try { await cold.adapter.start(); } catch (error) { deniedCold = error instanceof QuotaUnavailable && error.reason === "store-restart-window"; } check(deniedCold, "Cold shared store must deny before complete configured window");
        while (parseServerInfo(await restored.sendCommand(["INFO", "server"])).uptimeMs < 5000) await pause(100); await cold.adapter.start(); check(cold.adapter.isReady, "Recovery requires actual full configured uptime");
        report.restart = { windowMs: 5000, deniedAtUptimeMs: after.uptimeMs, readyAtUptimeMs: parseServerInfo(await restored.sendCommand(["INFO", "server"])).uptimeMs, ...failureObservation };
        failureObservation = undefined;
        // Only exact keys generated in this run may be deleted after restart.
        for (const key of cleanup) await restored.sendCommand(["DEL", key]); cleanup.clear();
      } finally { if (restored.isOpen) restored.destroy(); }
    }
    check(JSON.stringify(await hashes()) === JSON.stringify(initialHashes), "Core and verifier source must remain unchanged throughout actual execution");
    report.status = "passed"; report.checks = checks; report.completedAt = new Date().toISOString();
    await writeFile(path.join(root, ".cache/scalability", `quota-typed-results-${randomBytes(8).toString("hex")}.json`), JSON.stringify(report, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    console.log(JSON.stringify(report));
  } finally {
    for (const w of workers) await stopWorker(w).catch(() => w.child.kill());
    for (const a of apps) await closeApplication(a).catch(() => a.adapter.destroy());
    if (raw.isReady) for (const key of cleanup) await raw.sendCommand(["DEL", key]).catch(() => {});
    if (raw.isOpen) raw.destroy();
  }
}

const worker = process.argv[2] === "--worker";
void (worker ? workerMain(process.argv.slice(3)) : main(process.argv.slice(2))).catch(async error => {
  const result = { status: "failed", phase, checks, reason: error instanceof VerificationFailure ? error.message : "Private runtime diagnostics suppressed", category: error instanceof Error ? error.name : "unknown", capacityClaim: false, ...(failureObservation ? { observation: failureObservation } : {}) };
  if (worker) { process.send?.({ ready: false }); process.disconnect?.(); }
  else { await writeFile(path.join(root, ".cache/scalability", `quota-typed-failed-${Date.now()}.json`), JSON.stringify(result, null, 2) + "\n", { flag: "wx", mode: 0o600 }).catch(() => {}); console.log(JSON.stringify(result)); }
  process.exitCode = 1;
});
