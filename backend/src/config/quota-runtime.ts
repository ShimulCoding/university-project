import { MemoryStore } from "express-rate-limit";
import { createAuthRateLimiters, createUploadRateLimiter } from "./rate-limit";
import { env } from "./env";
import { createSensitiveActionLimits } from "../middlewares/sensitive-action-limits";
import { QuotaUnavailable, SharedQuotaAdapter, type SharedQuotaConfig } from "../security/quota-adapter";
import type { QuotaRuntime, QuotaStoreFactory } from "../security/quota-context";

export type QuotaSelection = { mode: "memory" } | { mode: "valkey"; shared: SharedQuotaConfig };

function environmentSelection(): QuotaSelection {
  if (env.QUOTA_STORE === "memory") return { mode: "memory" };
  // env's cross-field validation makes these required in shared mode.
  return { mode: "valkey", shared: {
    host: env.QUOTA_HOST!, port: env.QUOTA_PORT!, username: env.QUOTA_USERNAME!, password: env.QUOTA_PASSWORD!,
    namespace: env.QUOTA_NAMESPACE!, hmacKey: env.QUOTA_HMAC_KEY!, maxCounterKeys: env.QUOTA_MAX_COUNTER_KEYS!,
    trustedProxyHops: env.TRUST_PROXY_HOPS,
    ...(env.QUOTA_COMMAND_MS === undefined ? {} : { commandMs: env.QUOTA_COMMAND_MS }),
    ...(env.QUOTA_CONNECT_MS === undefined ? {} : { connectMs: env.QUOTA_CONNECT_MS }),
    ...(env.QUOTA_MAX_IN_FLIGHT === undefined ? {} : { maxInFlight: env.QUOTA_MAX_IN_FLIGHT }),
  } };
}

export function createQuotaRuntime(selection = environmentSelection()): QuotaRuntime {
  if (!selection || !["memory", "valkey"].includes(selection.mode)) throw new Error("Invalid quota mode.");
  if (selection.mode === "memory" && env.NODE_ENV === "production") throw new Error("Production requires shared request protection.");
  const adapter = selection.mode === "valkey" ? new SharedQuotaAdapter(selection.shared) : undefined;
  const memoryStores: MemoryStore[] = [];
  let closed = false;
  const store: QuotaStoreFactory = (policy, windowMs, refundable) => {
    if (adapter) return adapter.createStore(policy, windowMs, refundable);
    const value = new class extends MemoryStore {
      override async increment(key: string) {
        if (closed) throw new QuotaUnavailable("closed");
        return super.increment(key);
      }
    }();
    memoryStores.push(value); return value;
  };
  // Register every policy before start; no request can add a missing policy.
  const auth = createAuthRateLimiters(store);
  const actions = createSensitiveActionLimits(undefined, undefined, store);
  const upload = createUploadRateLimiter(store);
  const destroy = () => {
    closed = true;
    adapter?.destroy();
    for (const value of memoryStores) value.shutdown();
  };
  return {
    mode: selection.mode,
    middleware: Object.freeze({ ...auth, ...actions, upload }),
    get isReady() { return !closed && (adapter?.isReady ?? true); },
    async start() { if (closed) throw new Error("Quota runtime has closed."); await adapter?.start(); },
    async close() { closed = true; try { await adapter?.close(); } finally { for (const value of memoryStores) value.shutdown(); } },
    destroy,
  };
}

