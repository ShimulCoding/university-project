import { createHmac, randomBytes } from "node:crypto";
import { createClient } from "@redis/client";
import type { ClientRateLimitInfo, Options, Store } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { requireQuotaRequestContext } from "../utils/quota-request-work";
import { registryInit, registryIncrement } from "./quota-scripts";

export const quotaPolicies = ["auth", "login", "session", "mfa", "upload", "mutation", "documents", "reports"] as const;
export type QuotaPolicy = typeof quotaPolicies[number];
export type QuotaState = "new" | "starting" | "ready" | "failed" | "closing" | "closed";

export interface SharedQuotaConfig {
  host: "127.0.0.1" | "quota";
  port: number;
  username: string;
  password: string;
  namespace: string;
  hmacKey: string;
  maxCounterKeys: number;
  commandMs?: number;
  connectMs?: number;
  maxInFlight?: number;
  trustedProxyHops?: number;
}

export class QuotaUnavailable extends Error {
  readonly statusCode = 503;
  constructor(readonly reason = "unavailable") {
    super("Request protection is temporarily unavailable.");
    this.name = "QuotaUnavailable";
  }
}

function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) throw new TypeError("Invalid quota configuration.");
  return value;
}

function functionSource(value: unknown): string {
  if (typeof value !== "function") throw new TypeError("Invalid quota middleware configuration.");
  return Function.prototype.toString.call(value);
}

export function parseServerInfo(info: unknown): { runId: string; uptimeMs: number } {
  if (typeof info !== "string" || info.length > 65536) throw new QuotaUnavailable("invalid-info");
  const selected = new Map<string, string>();
  for (const line of info.split("\r\n")) {
    if (!line || line.startsWith("#")) continue;
    const colon = line.indexOf(":");
    if (colon < 1) throw new QuotaUnavailable("invalid-info");
    const key = line.slice(0, colon);
    if (selected.has(key)) throw new QuotaUnavailable("duplicate-info");
    selected.set(key, line.slice(colon + 1));
  }
  const runId = selected.get("run_id"), uptime = selected.get("uptime_in_seconds");
  if (selected.get("server_name") !== "valkey" || selected.get("valkey_version") !== "9.1.2" || !runId || !/^[a-f0-9]{40}$/.test(runId)) throw new QuotaUnavailable("invalid-server");
  if (!uptime || !/^(0|[1-9][0-9]{0,11})$/.test(uptime) || !Number.isSafeInteger(Number(uptime) * 1000)) throw new QuotaUnavailable("invalid-uptime");
  return { runId, uptimeMs: Number(uptime) * 1000 };
}

export function validateCounterReply(reply: unknown, windowMs: number, lease: true): [number, number, string];
export function validateCounterReply(reply: unknown, windowMs: number, lease?: false): [number, number];
export function validateCounterReply(reply: unknown, windowMs: number, lease = false): [number, number] | [number, number, string] {
  if (!Array.isArray(reply) || reply.length !== (lease ? 3 : 2)) throw new QuotaUnavailable("invalid-reply");
  const [hits, ttl, token]: unknown[] = reply;
  if (typeof hits !== "number" || !Number.isSafeInteger(hits) || hits < 1 || hits > 2147483647 || typeof ttl !== "number" || !Number.isSafeInteger(ttl) || ttl < 1 || ttl > windowMs) throw new QuotaUnavailable("invalid-counter");
  if (lease) {
    if (typeof token !== "string" || !/^[a-f0-9]{32}$/.test(token)) throw new QuotaUnavailable("invalid-lease");
    return [hits, ttl, token];
  }
  return [hits, ttl];
}

// Keep the maintained store's increment/retry/expiry handling, replacing only
// its demonstrated unsafe nonexpiring-counter reset with the reviewed v2 Lua.
class GuardedRedisStore extends RedisStore {
  override async loadIncrementScript(): Promise<string> {
    const reply = await this.sendCommand({ isReadOnly: false, command: ["SCRIPT", "LOAD", registryIncrement] });
    if (typeof reply !== "string" || !/^[a-f0-9]{40}$/.test(reply)) throw new QuotaUnavailable("invalid-script");
    return reply;
  }

  override async loadGetScript(key?: string): Promise<string> {
    // RedisStore.init starts both loads together. Sequence them so the valid
    // one-command admission limit also permits startup and fresh recovery.
    await this.incrementScriptSha;
    return super.loadGetScript(key);
  }
}

type PolicyRecord = {
  policy: QuotaPolicy;
  prefix: string;
  windowMs: number;
  refundable: boolean;
  initialized: boolean;
  invalid: boolean;
  limit?: number;
  options?: Options;
  ordinary?: GuardedRedisStore;
  script?: string;
};

// Retain only the lifecycle/raw-command surface this adapter owns. This avoids
// widening the client's module/RESP generics or asserting a different client.
interface OwnedClient {
  readonly isReady: boolean;
  readonly isOpen: boolean;
  sendCommand(command: string[]): Promise<unknown>;
  close(): Promise<void>;
  destroy(): void;
}
class ScriptMissing extends Error {
  constructor() { super("NOSCRIPT"); }
}

export class SharedQuotaAdapter {
  private readonly config: Required<SharedQuotaConfig>;
  private client: OwnedClient | undefined;
  private readonly stores = new Map<QuotaPolicy, PolicyRecord>();
  private currentState: QuotaState = "new";
  private starting: Promise<void> | undefined;
  private closing: Promise<void> | undefined;
  private readonly pending = new Set<symbol>();
  private failures = 0;
  private commands = 0;
  private highWater = 0;
  private invalidConfiguration = false;

  constructor(config: SharedQuotaConfig) {
    if (!config || !["127.0.0.1", "quota"].includes(config.host) || typeof config.namespace !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}(?::[a-z0-9][a-z0-9-]{0,63}){0,2}$/.test(config.namespace) || typeof config.hmacKey !== "string" || !/^[a-f0-9]{64}$/.test(config.hmacKey) || typeof config.username !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(config.username) || typeof config.password !== "string" || config.password.length < 32 || config.password.length > 1024) throw new TypeError("Invalid quota configuration.");
    this.config = {
      ...config,
      port: integer(config.port, 1, 65535),
      maxCounterKeys: integer(config.maxCounterKeys, 1, 1000000),
      commandMs: integer(config.commandMs ?? 1000, 250, 1000),
      connectMs: integer(config.connectMs ?? 2000, 250, 5000),
      maxInFlight: integer(config.maxInFlight ?? 64, 1, 256),
      trustedProxyHops: integer(config.trustedProxyHops ?? 0, 0, 10),
    };
  }

  get state(): QuotaState { return this.currentState; }
  get isReady(): boolean { return this.currentState === "ready" && this.client?.isReady === true; }
  get metrics() { return { state: this.state, failures: this.failures, commands: this.commands, inFlight: this.pending.size, highWater: this.highWater }; }
  private get registryKey() { return `${this.config.namespace}:v2:registry`; }
  private get registryCountKey() { return `${this.config.namespace}:v2:registry-count`; }

  private keyFor(policy: QuotaPolicy, identity: string): string {
    if (typeof identity !== "string" || identity.length === 0 || Buffer.byteLength(identity) > 512) throw new QuotaUnavailable("invalid-identity");
    return createHmac("sha256", Buffer.from(this.config.hmacKey, "hex")).update(policy).update("\0").update(identity).digest("hex");
  }

  createStore(policy: QuotaPolicy, windowMs: number, refundable = false): Store {
    if (this.currentState !== "new" || !quotaPolicies.includes(policy) || this.stores.has(policy) || refundable !== (policy === "login")) {
      this.invalidConfiguration = true;
      throw new TypeError("Invalid quota policy configuration.");
    }
    try { integer(windowMs, 100, 900000); } catch { this.invalidConfiguration = true; throw new TypeError("Invalid quota policy configuration."); }
    const prefix = `${this.config.namespace}:v2:${policy}:`;
    const record: PolicyRecord = { policy, prefix, windowMs, refundable, initialized: false, invalid: false };
    if (!refundable) record.ordinary = new GuardedRedisStore({ prefix, sendCommand: async (...command) => {
      if (command[0] === "EVALSHA") {
        const fullKey = command[3];
        if (command.length !== 5 || command[2] !== "1" || !fullKey?.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(fullKey.slice(prefix.length))) { this.trip(); throw new QuotaUnavailable("invalid-command"); }
        const reply = await this.send(this.counterCommand(record, command[1], fullKey.slice(prefix.length), "", "ordinary"));
        try { return validateCounterReply(reply, windowMs); } catch (error) { this.trip(); throw error; }
      }
      if (command.length !== 3 || command[0] !== "SCRIPT" || command[1] !== "LOAD") { this.trip(); throw new QuotaUnavailable("invalid-command"); }
      return this.load(command[2]!);
    } });
    this.stores.set(policy, record);
    return {
      localKeys: false,
      prefix,
      init: (options) => {
        try {
          if (record.initialized || record.invalid || options.windowMs !== windowMs || Boolean(options.skipSuccessfulRequests) !== refundable || options.skipFailedRequests || (refundable && functionSource(options.requestWasSuccessful).replace(/\s/g, "") !== "(_request,response)=>response.statusCode<400")) throw new TypeError("Invalid quota middleware configuration.");
          record.limit = integer(options.limit, 1, 1000000);
          record.options = options;
          record.initialized = true;
        } catch {
          record.invalid = true; this.invalidConfiguration = true;
          throw new TypeError("Invalid quota middleware configuration.");
        }
      },
      increment: async (identity): Promise<ClientRateLimitInfo> => {
        this.assertReady();
        const key = this.keyFor(policy, identity);
        if (!refundable) return record.ordinary!.increment(key);
        let context;
        try { context = requireQuotaRequestContext(); } catch { this.trip(); throw new QuotaUnavailable("missing-request-lease"); }
        if (context.leases.has(policy)) { this.trip(); throw new QuotaUnavailable("duplicate-request-lease"); }
        const generation = randomBytes(16).toString("hex");
        // Reserve the policy before awaiting the reply, so overlapping limiter
        // invocations cannot both pass the duplicate-context check.
        const lease = { key, token: generation, refunded: false };
        context.leases.set(policy, lease);
        const reply = await this.leaseCommand(record, key, generation, "lease");
        let parsed: [number, number, string];
        try { parsed = validateCounterReply(reply, windowMs, true); } catch (error) { this.trip(); throw error; }
        lease.token = parsed[2];
        return { totalHits: parsed[0], resetTime: new Date(Date.now() + parsed[1]) };
      },
      decrement: async (identity) => {
        let settle: (() => void) | undefined;
        // ERL does not await this chain. Catch everything, including missing or
        // closed context, before issuing a refund; failure retains its count.
        try {
          const context = requireQuotaRequestContext();
          settle = context.beginRefund(); // Synchronous, before the first await.
          this.assertReady();
          if (!refundable) throw new QuotaUnavailable("unexpected-refund");
          const key = this.keyFor(policy, identity), lease = context.leases.get(policy);
          if (!lease || lease.key !== key || lease.refunded) throw new QuotaUnavailable("invalid-refund");
          lease.refunded = true;
          const reply = await this.leaseCommand(record, key, lease.token, "refund");
          if (reply !== 0 && reply !== 1) throw new QuotaUnavailable("invalid-refund-reply");
        } catch { this.trip(); }
        finally { settle?.(); }
      },
      resetKey: async () => { throw new QuotaUnavailable("reset-not-supported"); },
    };
  }

  private counterCommand(record: PolicyRecord, sha: string | undefined, key: string, token: string, mode: "ordinary" | "lease" | "refund"): string[] {
    if (!sha || !/^[a-f0-9]{40}$/.test(sha)) throw new QuotaUnavailable("invalid-script");
    return ["EVALSHA", sha, "3", record.prefix + key, this.registryKey, this.registryCountKey, String(record.windowMs), String(this.config.maxCounterKeys), record.policy + ":" + key, token, mode];
  }

  private async leaseCommand(record: PolicyRecord, key: string, token: string, mode: "lease" | "refund"): Promise<unknown> {
    try { return await this.send(this.counterCommand(record, record.script, key, token, mode)); }
    catch (error) {
      if (!(error instanceof ScriptMissing)) throw error;
      record.script = await this.load(registryIncrement);
      return this.send(this.counterCommand(record, record.script, key, token, mode));
    }
  }

  private assertReady() { if (!this.isReady) throw new QuotaUnavailable("not-ready"); }
  private trip() {
    this.failures++;
    if (this.currentState !== "closed" && this.currentState !== "closing") this.currentState = "failed";
    if (this.client?.isOpen) this.client.destroy();
  }

  private async bound<T>(operation: () => Promise<T>, timeoutMs: number): Promise<T> {
    if (this.pending.size >= this.config.maxInFlight) throw new QuotaUnavailable("backpressure");
    const token = Symbol();
    let timer: NodeJS.Timeout | undefined;
    this.pending.add(token); this.highWater = Math.max(this.highWater, this.pending.size);
    try {
      return await Promise.race([Promise.resolve().then(operation), new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { this.trip(); reject(new QuotaUnavailable("deadline")); }, timeoutMs);
      })]);
    } finally { clearTimeout(timer); this.pending.delete(token); }
  }

  private async send(command: string[]): Promise<unknown> {
    const client = this.client;
    if (!["starting", "ready"].includes(this.currentState) || !client?.isReady) throw new QuotaUnavailable("not-ready");
    this.commands++;
    try { return await this.bound(() => client.sendCommand(command), this.config.commandMs); }
    catch (error) {
      if (error instanceof Error && /^NOSCRIPT(?:\s|$)/.test(error.message)) throw new ScriptMissing();
      if (error instanceof Error && /^(?:ERR )?QUOTA_CARDINALITY(?:\s|$)/.test(error.message)) throw new QuotaUnavailable("cardinality");
      if (error instanceof Error && /^(?:ERR )?QUOTA_CONFIGURATION(?:\s|$)/.test(error.message)) { this.trip(); throw new QuotaUnavailable("configuration-mismatch"); }
      if (!(error instanceof QuotaUnavailable && error.reason === "backpressure")) this.trip();
      throw new QuotaUnavailable(error instanceof QuotaUnavailable ? error.reason : "store-error");
    }
  }

  private async load(script: string): Promise<string> {
    const reply = await this.send(["SCRIPT", "LOAD", script]);
    if (typeof reply !== "string" || !/^[a-f0-9]{40}$/.test(reply)) { this.trip(); throw new QuotaUnavailable("invalid-script"); }
    return reply;
  }

  async start(): Promise<void> {
    if (this.isReady) return;
    if (this.starting) return this.starting;
    if (!["new", "failed"].includes(this.currentState) || this.invalidConfiguration || this.stores.size !== quotaPolicies.length || quotaPolicies.some(policy => !this.stores.get(policy)?.initialized || this.stores.get(policy)?.invalid)) throw new QuotaUnavailable("invalid-start");
    this.currentState = "starting";
    this.starting = this.connect().catch(error => { this.trip(); throw error instanceof QuotaUnavailable ? error : new QuotaUnavailable("startup-failed"); }).finally(() => { this.starting = undefined; });
    return this.starting;
  }

  private async connect(): Promise<void> {
    const { host, port, username, password, maxInFlight, connectMs } = this.config;
    const client = createClient({ socket: { host, port, connectTimeout: connectMs, reconnectStrategy: false }, username, password, disableOfflineQueue: true, commandsQueueMaxLength: maxInFlight, disableClientInfo: true, maintNotifications: "disabled" });
    this.client = client;
    client.on("error", () => this.trip());
    client.on("end", () => { if (this.currentState !== "closed" && this.currentState !== "closing") this.currentState = "failed"; });
    await this.bound(() => client.connect(), connectMs);
    const server = parseServerInfo(await this.send(["INFO", "server"]));
    if (server.uptimeMs < Math.max(...[...this.stores.values()].map(store => store.windowMs))) throw new QuotaUnavailable("store-restart-window");
    // Only the final HMAC is stored. Function sources stay in this process.
    // Different compiled semantics deliberately deny mixed rolling deployments;
    // a namespace/secret/configuration transition needs a reviewed handoff.
    const policies = [...this.stores.values()].map(({ policy, windowMs, limit, refundable, options }) => ({
      policy, windowMs, limit, refundable,
      skip: functionSource(options!.skip), keyGenerator: functionSource(options!.keyGenerator), requestWasSuccessful: functionSource(options!.requestWasSuccessful),
    })).sort((left, right) => left.policy.localeCompare(right.policy));
    const fingerprint = createHmac("sha256", Buffer.from(this.config.hmacKey, "hex")).update(JSON.stringify({ protocol: 2, pruneBatch: 32, maxCounterKeys: this.config.maxCounterKeys, trustedProxyHops: this.config.trustedProxyHops, policies })).digest("hex");
    const initSha = await this.load(registryInit);
    const initialized = await this.send(["EVALSHA", initSha, "3", `${this.config.namespace}:v2:configuration`, this.registryKey, this.registryCountKey, fingerprint, String(this.config.maxCounterKeys)]);
    if (initialized !== 0 && initialized !== 1) throw new QuotaUnavailable("invalid-configuration-reply");
    for (const store of this.stores.values()) {
      if (store.refundable) store.script = await this.load(registryIncrement);
      else await store.ordinary!.init(store.options!);
    }
    if (this.currentState !== "starting" || !client.isReady) throw new QuotaUnavailable("startup-interrupted");
    this.currentState = "ready";
  }

  async close(): Promise<void> {
    if (this.closing) return this.closing;
    if (this.currentState === "closed") return;
    this.currentState = "closing";
    const client = this.client;
    this.closing = (async () => {
      try { if (client?.isOpen) await this.bound(() => client.close(), this.config.commandMs); }
      catch { if (client?.isOpen) client.destroy(); }
      finally { this.currentState = "closed"; }
    })();
    return this.closing;
  }

  destroy(): void {
    this.currentState = "closed";
    if (this.client?.isOpen) this.client.destroy();
  }
}
