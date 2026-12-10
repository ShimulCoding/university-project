import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createServer } from "node:http";
import { performance } from "node:perf_hooks";
import type { QuotaRuntime } from "../src/security/quota-context";
import { startQuotaRecovery } from "../src/security/quota-recovery";
import { createGracefulShutdown, RequestWork } from "../src/utils/request-work";

// Exercise the production scheduler with genuine wall-clock timers/randomness.
// Only runtime.start is controlled; no application/env/ORM module is imported.
type Scheduled = { delayMs: number; createdMs: number; firedMs?: number; timer: NodeJS.Timeout };
const timerOwner = new AsyncLocalStorage<string>();
const schedules = new Map<string, Scheduled[]>();
const realSetTimeout = global.setTimeout;
const stops: (() => void)[] = [];
const diagnostics: unknown[][] = [];
let checks = 0;
function check(condition: unknown, message: string) { assert(condition, message); checks++; }
function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
const pause = (ms: number) => new Promise<void>(resolve => realSetTimeout(resolve, ms));
async function until(predicate: () => boolean, label: string, timeoutMs = 4000) {
  const end = performance.now() + timeoutMs;
  while (!predicate()) {
    assert(performance.now() < end, label);
    await pause(10);
  }
}
function runtime(start: () => Promise<void>, ready = () => false, mode: "memory" | "valkey" = "valkey"): QuotaRuntime {
  return { mode, get isReady() { return ready(); }, middleware: {} as QuotaRuntime["middleware"], start,
    async close() {}, destroy() {} };
}
function start(name: string, quota: QuotaRuntime, work = new RequestWork()) {
  schedules.set(name, []);
  const stop = timerOwner.run(name, () => startQuotaRecovery(quota, work));
  stops.push(stop);
  return { stop, work, timers: schedules.get(name)! };
}
function validateTimers(timers: Scheduled[], bases: number[]) {
  check(timers.length === bases.length, "Unexpected recovery timer count.");
  for (let index = 0; index < bases.length; index++) {
    const timer = timers[index]!, base = bases[index]!;
    check(Number.isInteger(timer.delayMs), "Recovery delay is not an integer.");
    check(timer.delayMs >= base && timer.delayMs <= base + Math.floor(base / 4), "Backoff/jitter escaped its production bound.");
    check(!timer.timer.hasRef(), "Recovery timer keeps the process alive.");
    if (timer.firedMs !== undefined) check(timer.firedMs - timer.createdMs >= timer.delayMs - 5, "Recovery timer fired before its real delay.");
  }
}

async function memoryAndCancellation() {
  let calls = 0, readinessReads = 0;
  const memory = start("memory", runtime(async () => { calls++; }, () => { readinessReads++; return false; }, "memory"));
  memory.stop(); memory.stop();
  const stopped = start("stopped-before-attempt", runtime(async () => { calls++; }));
  stopped.stop(); stopped.stop();
  const draining = start("draining-before-attempt", runtime(async () => { calls++; }));
  draining.work.startDraining();
  await pause(1400);
  check(calls === 0, "Cancelled/draining/memory recovery started work.");
  check(readinessReads === 0, "Memory mode inspected runtime readiness.");
  check(memory.timers.length === 0, "Memory mode scheduled a recovery timer.");
  validateTimers(stopped.timers, [1000]);
  validateTimers(draining.timers, [1000]);
  check(draining.work.activeCount === 0, "Draining work acquired an attempt lease.");
}

async function pendingStop() {
  const pending = deferred();
  let calls = 0;
  const fixture = start("pending-stop", runtime(() => { calls++; return pending.promise; }));
  await until(() => calls === 1, "Pending recovery did not start.");
  check(fixture.work.activeCount === 1, "Pending recovery is not drain owned.");
  let idle = false;
  const waiter = fixture.work.waitForIdle();
  void waiter.promise.then(() => { idle = true; });
  await pause(1450);
  check(!idle && fixture.work.activeCount === 1, "Unsettled attempt released its work lease.");
  check(calls === 1 && fixture.timers.length === 1, "Pending recovery overlapped or replayed work.");
  fixture.stop(); fixture.stop();
  pending.reject(new Error("synthetic-private-recovery-diagnostic"));
  await until(() => idle && fixture.work.activeCount === 0, "Stopped attempt did not settle its work lease.");
  await pause(1400);
  check(calls === 1 && fixture.timers.length === 1, "Stopped pending attempt scheduled another recovery.");
  validateTimers(fixture.timers, [1000]);
  waiter.cancel();
}

async function drainWithoutStop() {
  const pending = deferred();
  let calls = 0;
  const fixture = start("draining-pending", runtime(() => { calls++; return pending.promise; }));
  await until(() => calls === 1, "Drain fixture did not start.");
  fixture.work.startDraining();
  check(fixture.work.activeCount === 1, "Drain prematurely released pending recovery.");
  pending.resolve();
  await until(() => fixture.work.activeCount === 0, "Draining attempt did not settle.");
  await pause(1400);
  check(calls === 1 && fixture.timers.length === 1, "Recovery scheduled again after drain.");
  validateTimers(fixture.timers, [1000]);
}

async function gracefulDrain() {
  const pending = deferred();
  let calls = 0, disconnects = 0, closes = 0, destroys = 0;
  const quota = runtime(() => { calls++; return pending.promise; });
  quota.close = async () => { closes++; };
  quota.destroy = () => { destroys++; };
  const fixture = start("graceful-drain", quota);
  await until(() => calls === 1, "Graceful drain fixture did not start.");
  const drain = createGracefulShutdown({ server: createServer(), work: fixture.work,
    stopMaintenance: fixture.stop, deadlineMs: 4000,
    disconnect: async () => { check(fixture.work.activeCount === 0, "Disconnect preceded recovery settlement."); disconnects++; await quota.close(); },
    forceCleanup: quota.destroy,
  });
  const result = drain();
  check(drain() === result, "Graceful drain did not preserve its single pending result.");
  await pause(1400);
  check(disconnects === 0 && closes === 0 && destroys === 0, "Drain cleaned up before pending recovery settled.");
  check(!fixture.work.isReady && fixture.work.activeCount === 1, "Drain admitted new work or lost its recovery lease.");
  pending.resolve();
  const settled = await result;
  check(settled.status === "completed" && settled.unfinishedWork === 0, "Recovery prevented clean graceful drain.");
  check(disconnects === 1 && closes === 1 && destroys === 0, "Graceful drain duplicated/forced quota cleanup.");
  await pause(1400);
  check(calls === 1 && fixture.timers.length === 1, "Graceful drain scheduled a new recovery.");
  validateTimers(fixture.timers, [1000]);
}

async function successAndReadyReset() {
  let calls = 0, ready = false;
  const fixture = start("success-reset", runtime(async () => {
    calls++;
    if (calls < 3) throw new Error("synthetic-private-recovery-diagnostic");
    ready = true;
  }, () => ready));
  await until(() => fixture.timers.length >= 5, "Successful recovery did not resume ready-state polling.", 14000);
  check(calls === 3 && fixture.work.activeCount === 0, "Healthy runtime was restarted or retained work.");
  fixture.stop();
  validateTimers(fixture.timers, [1000, 2000, 4000, 1000, 1000]);

  let readyCalls = 0, externalReady = false;
  const external = start("ready-reset", runtime(async () => { readyCalls++; throw new Error("synthetic-private-recovery-diagnostic"); }, () => externalReady));
  await until(() => external.timers.length === 2, "Ready branch fixture did not back off.");
  externalReady = true;
  await until(() => external.timers.length === 3, "Ready branch did not reset backoff.");
  external.stop();
  check(readyCalls === 1 && external.work.activeCount === 0, "Already ready runtime started another connection attempt.");
  validateTimers(external.timers, [1000, 2000, 1000]);
}

async function fullBackoff() {
  let calls = 0, inFlight = 0, maxInFlight = 0;
  const fixture = start("full-backoff", runtime(async () => {
    calls++; inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    try { await pause(15); throw new Error("synthetic-private-recovery-diagnostic"); }
    finally { inFlight--; }
  }));
  await until(() => fixture.timers.length === 7, "Recovery did not reach and retain its capped backoff.", 90000);
  fixture.stop();
  check(calls === 6 && maxInFlight === 1 && inFlight === 0, "Recovery overlapped or replayed a connection attempt.");
  check(fixture.work.activeCount === 0, "Failed attempts retained work leases.");
  validateTimers(fixture.timers, [1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  await pause(1400);
  check(calls === 6 && fixture.timers.length === 7, "Stopped capped recovery restarted.");
}

async function main() {
  const started = performance.now();
  const originalError = console.error;
  // Observe actual timers without changing callbacks, delay, randomness or refs.
  global.setTimeout = ((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    const owner = timerOwner.getStore();
    if (!owner) return realSetTimeout(callback, delay, ...args);
    const recorded: Scheduled = { delayMs: delay ?? 0, createdMs: performance.now(), timer: undefined! };
    recorded.timer = realSetTimeout((...values: unknown[]) => { recorded.firedMs = performance.now(); callback(...values); }, delay, ...args);
    schedules.get(owner)!.push(recorded);
    return recorded.timer;
  }) as typeof setTimeout;
  console.error = (...values: unknown[]) => { diagnostics.push(values); };
  try {
    await Promise.all([memoryAndCancellation(), pendingStop(), drainWithoutStop(), gracefulDrain(), successAndReadyReset(), fullBackoff()]);
    check(diagnostics.length === 10, "Unexpected number of failure diagnostics.");
    for (const values of diagnostics) check(values.length === 1 && values[0] === JSON.stringify({ event: "quota.recovery.failure" }), "Recovery logged a nonfixed field or private exception.");
    const forbidden = Object.keys(require.cache).filter(file => /[\\/](@prisma|\.prisma|dotenv)[\\/]|[\\/]backend[\\/]src[\\/](app|server|config[\\/](env|prisma|quota-runtime))\.[tj]s$/.test(file));
    check(forbidden.length === 0, "Recovery fixture imported application/env/database code.");
    console.log(JSON.stringify({ status: "passed", checks, runtime: process.version, elapsedMs: Math.round(performance.now() - started),
      realTimers: true, backoffBaseMs: [1000, 2000, 4000, 8000, 16000, 30000, 30000],
      observedBackoffMs: schedules.get("full-backoff")!.map(value => value.delayMs), recoveryFailures: diagnostics.length,
      applicationDatabaseImports: forbidden.length, sharedStoreOrDatabaseClaim: false }));
  } finally {
    for (const stop of stops) stop();
    global.setTimeout = realSetTimeout;
    console.error = originalError;
  }
}

void main().catch(() => { console.error("Quota recovery verification failed; synthetic diagnostic values suppressed."); process.exitCode = 1; });
