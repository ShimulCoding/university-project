import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import express from "express";
import rateLimit, { MemoryStore, type Options } from "express-rate-limit";
import { createAuthRateLimiters } from "../src/config/rate-limit";
import { quotaPolicyLogger } from "../src/security/quota-context";

async function main() {
  const canary = "invalid-fixture-ip-" + randomUUID();
  const originalError = console.error;
  const stores: MemoryStore[] = [];
  const messages: string[] = [];
  let checks = 0;
  console.error = (...values: unknown[]) => { messages.push(values.map(value => typeof value === "string" ? value : inspect(value)).join(" ")); };
  const provider = () => { const store = new MemoryStore(); stores.push(store); return store; };
  const baselineStore = provider();
  const product = createAuthRateLimiters(provider);
  const app = express();
  app.use("/baseline", (request, _response, next) => { Object.defineProperty(request, "ip", { value: canary }); next(); }, rateLimit({ windowMs: 900000, limit: 10, store: baselineStore }));
  app.use("/product", (request, _response, next) => { Object.defineProperty(request, "ip", { value: canary }); next(); }, product.auth);
  app.get(["/baseline", "/product"], (_request, response) => response.sendStatus(204));
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>(resolve => server.listening ? resolve() : server.once("listening", resolve));
    const address = server.address(); assert(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;
    assert.equal((await fetch(base + "/baseline")).status, 204); checks++;
    assert(messages.some(message => message.includes(canary)), "Negative control did not reproduce raw IP logging"); checks++;
    messages.length = 0;
    assert.equal((await fetch(base + "/product")).status, 204); checks++;
    assert(messages.length > 0, "The maintained IP validator was disabled instead of safely logged"); checks++;
    assert(messages.every(message => message === JSON.stringify({ event: "quota.policy.failure" }))); checks++;
    assert(!messages.join("\n").includes(canary)); checks++;
    const logger: Options["logger"] = quotaPolicyLogger;
    logger.error(new Error(canary)); logger.warn(new Error(canary));
    assert.equal(messages.at(-2), JSON.stringify({ event: "quota.policy.failure" })); checks++;
    assert.equal(messages.at(-1), JSON.stringify({ event: "quota.policy.warning" })); checks++;
    assert(!messages.join("\n").includes(canary)); checks++;
    assert(!Object.keys(require.cache).some(file => /[\\/](@prisma|\.prisma|dotenv)[\\/]|[\\/]backend[\\/]src[\\/](app|config[\\/]env)\.[tj]s$/.test(file))); checks++;
  } finally {
    console.error = originalError;
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    for (const store of stores) store.shutdown();
  }
  console.log(JSON.stringify({ status: "passed", checks, rawIpNegativeControl: true, validatorRetained: true, productPrivateValueLogged: false, applicationDatabaseImports: 0 }));
}

void main().catch(() => { console.error("Quota logging verification failed; synthetic diagnostic values suppressed."); process.exitCode = 1; });
