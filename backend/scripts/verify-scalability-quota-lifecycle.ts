import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit, { type Store } from 'express-rate-limit';
import { beginTrackedWork, bindRequestWork, createGracefulShutdown, readinessHandler, RequestWork, type ShutdownResult } from '../src/utils/request-work';
import { getQuotaRequestContext, requireQuotaRequestContext, withQuotaRequestWork, type QuotaRequestContext } from '../src/utils/quota-request-work';
import { bindQuotaRuntime, delegateQuota, quotaErrorHandler, type QuotaRuntime } from '../src/security/quota-context';
import { QuotaUnavailable } from '../src/security/quota-adapter';
import { createSensitiveActionLimits } from '../src/middlewares/sensitive-action-limits';

// Synthetic store controls timing only. No shared-store correctness is claimed.
const baselineContexts = new AsyncLocalStorage<QuotaRequestContext>();
let checks = 0;
let contextChecks = 0;
let infrastructureChecks = 0;
const check = (condition: unknown, message: string) => { assert(condition, message); checks++; };
const checkContext = (condition: unknown, message: string) => { assert(condition, message); contextChecks++; };
const checkInfrastructure = (condition: unknown, message: string) => { assert(condition, message); infrastructureChecks++; };
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
async function bounded<T>(promise: Promise<T>, label: string, ms = 2500): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`Barrier deadline: ${label}`)), ms); })]); }
  finally { clearTimeout(timer); }
}
const turn = () => new Promise<void>(resolve => setImmediate(resolve));

function baselineLimiter(limiter: ReturnType<typeof rateLimit>) {
  return async (request: Request, response: Response, next: NextFunction) => {
    const release = beginTrackedWork(response);
    if (!release) return;
    // Deliberately reproduce the old invocation-only tracking. A separate local
    // context supplies fake generation metadata without using the fixed helper.
    const context: QuotaRequestContext = { leases: new Map(), beginRefund: () => () => {} };
    await baselineContexts.run(context, async () => {
      try { await limiter(request, response, next); } finally { release(); }
    });
  };
}

class FixtureWork extends RequestWork {
  releases = 0;
  override begin() {
    const release = super.begin();
    if (!release) return null;
    let settled = false;
    return () => { if (settled) return; settled = true; this.releases++; release(); };
  }
}

type Options = { name: string; fixed?: boolean; status?: number; hits?: number; holdIncrement?: boolean; holdRefund?: boolean; finishDuringIncrement?: boolean; abort?: boolean; incrementError?: boolean; refundError?: boolean; expired?: boolean; deadline?: boolean };
type ScenarioStats = {
  name: string; fixed: boolean; releases: number; increments: number; refunds: number;
  refundSettled: boolean; disconnects: number; failed: boolean; controllers: number;
  refundWorkAtStart?: number; disconnectWithRefundPending?: boolean; workAtDisconnect?: number;
  result?: ShutdownResult; status?: number; forceDestroyed?: boolean; forceCleanups: number;
};
async function scenario(options: Options) {
  const work = new FixtureWork(), app = express();
  const incrementStarted = deferred(), incrementGate = deferred(), refundStarted = deferred(), refundGate = deferred();
  const terminal = deferred(), shutdownBegan = deferred(), disconnected = deferred();
  const stats: ScenarioStats = { name: options.name, fixed: options.fixed !== false, releases: 0, increments: 0, refunds: 0, refundSettled: false, disconnects: 0, failed: false, controllers: 0, forceCleanups: 0 };
  let savedContext: QuotaRequestContext | undefined;
  let response!: Response, shutdownPromise: ReturnType<ReturnType<typeof createGracefulShutdown>> | undefined;
  let startDrain!: ReturnType<typeof createGracefulShutdown>;
  app.use(bindRequestWork(work));
  app.use((_request, res, next) => {
    response = res;
    const start = () => { terminal.resolve(); if (!shutdownPromise) { shutdownPromise = startDrain(); shutdownBegan.resolve(); } };
    // Registered before the actual ERL finishPromise listener.
    res.once('finish', start); res.once('close', start);
    next();
  });
  const store: Store = {
    localKeys: true,
    init(config) { check(config.skipSuccessfulRequests === true, `${options.name}: successful refund disabled`); },
    async increment(identity) {
      // Preserve ERL default IP validation and IPv6 normalization; HMAC only here.
      const key = createHmac('sha256', Buffer.alloc(32, 7)).update('login\0').update(identity).digest('hex');
      const context = getQuotaRequestContext() ?? baselineContexts.getStore(); assert(context); savedContext = context;
      context.leases.set('login', { key, token: 'fixture-generation', refunded: false });
      stats.increments++; incrementStarted.resolve();
      if (options.holdIncrement) await incrementGate.promise;
      if (options.incrementError) throw new Error('Synthetic store failure');
      return { totalHits: options.hits ?? 1, resetTime: new Date(Date.now() + (options.expired ? -1 : 900000)) };
    },
    async decrement(identity) {
      const context = getQuotaRequestContext() ?? baselineContexts.getStore(); assert(context);
      const key = createHmac('sha256', Buffer.alloc(32, 7)).update('login\0').update(identity).digest('hex');
      assert.equal(context.leases.get('login')?.key, key);
      check(!stats.fixed || work.activeCount > 0, 'Refund began after fixed lease release');
      stats.refundWorkAtStart = work.activeCount;
      const finish = context.beginRefund();
      stats.refunds++; refundStarted.resolve();
      try {
        if (options.holdRefund) await refundGate.promise;
        if (options.refundError) throw new Error('Synthetic refund failure');
      } catch { stats.failed = true; }
      finally {
        stats.refundSettled = true; finish();
        const afterFirstSettlement = work.activeCount;
        finish();
        checkContext(work.activeCount === afterFirstSettlement, `${options.name}: duplicate refund settlement changed active work`);
      }
    },
    resetKey() { throw new Error('Unexpected reset'); },
  };
  const limiter = rateLimit({ windowMs: 900000, limit: 1, skipSuccessfulRequests: true, standardHeaders: 'draft-7', legacyHeaders: false, store });
  app.use(stats.fixed ? withQuotaRequestWork(limiter) : baselineLimiter(limiter));
  app.use((_request, res) => { if (!res.destroyed && !res.writableEnded) { stats.controllers++; res.sendStatus(options.status ?? 204); } });
  app.use((_error: unknown, _request: Request, res: Response, _next: NextFunction) => { if (!res.destroyed && !res.writableEnded) res.status(503).json({ message: 'Synthetic quota unavailable' }); });
  const server = app.listen(0, '127.0.0.1');
  await bounded(new Promise<void>(resolve => server.once('listening', resolve)), 'listen');
  startDrain = createGracefulShutdown({ server, work, deadlineMs: options.deadline ? 100 : 2000, stopMaintenance() {}, async disconnect() {
    stats.disconnects++; stats.disconnectWithRefundPending = stats.refunds > 0 && !stats.refundSettled;
    stats.workAtDisconnect = work.activeCount; disconnected.resolve();
  }, forceCleanup() {
    stats.forceCleanups++; stats.forceDestroyed = true;
    refundGate.resolve();
  } });
  const address = server.address(); assert(address && typeof address !== 'string');
  const clientDone = deferred<number>();
  const client = httpRequest({ host: '127.0.0.1', port: address.port, path: '/', agent: false, headers: { Connection: 'close' } }, res => {
    res.resume(); res.once('end', () => clientDone.resolve(res.statusCode ?? 0));
  });
  client.on('error', () => clientDone.resolve(0)); client.end();
  try {
    await bounded(incrementStarted.promise, 'increment started');
    if (options.finishDuringIncrement) {
      response.sendStatus(204);
      await bounded(shutdownBegan.promise, 'finish during increment');
      await turn(); await turn();
      check(work.activeCount === 1 && stats.disconnects === 0, `${options.name}: held increment lease lost`);
      incrementGate.resolve();
    } else if (options.abort) {
      client.destroy();
      await bounded(terminal.promise, 'abort observed');
      await turn();
      check(work.activeCount === 1 && stats.disconnects === 0, `${options.name}: abort released increment`);
      incrementGate.resolve();
    }
    const expectsRefund = !options.abort && !options.incrementError && !options.expired && (options.status ?? 204) < 400 && (options.hits ?? 1) <= 1;
    await bounded(shutdownBegan.promise, 'shutdown began');
    if (expectsRefund) {
      await bounded(refundStarted.promise, 'refund started');
      if (options.holdRefund) {
        if (!stats.fixed) {
          await bounded(disconnected.promise, 'baseline early disconnect');
          check(stats.disconnectWithRefundPending === true, `${options.name}: negative control did not expose early disconnect`);
        } else if (!options.deadline) {
          await turn(); await turn();
          check(work.activeCount === 1 && stats.disconnects === 0, `${options.name}: refund escaped shutdown`);
        }
        if (!options.deadline) refundGate.resolve();
      }
    }
    const result = await bounded(shutdownPromise!, 'shutdown result');
    stats.result = result;
    if (options.deadline) {
      check(result.status === 'failed' && result.reason === 'deadline' && result.unfinishedWork === 1, `${options.name}: deadline did not retain unfinished work`);
      check(stats.disconnects === 0, `${options.name}: disconnected before refund at deadline`);
      checkInfrastructure(stats.forceCleanups === 1 && stats.forceDestroyed, `${options.name}: real shutdown force callback missing`);
      await bounded(work.waitForIdle().promise, 'forced refund settlement');
      await turn(); check(stats.disconnects === 0, `${options.name}: late disconnect after deadline`);
    } else {
      check(result.status === 'completed' && work.activeCount === 0, `${options.name}: incomplete drain`);
      check(stats.disconnects === 1 && stats.workAtDisconnect === 0, `${options.name}: disconnect count/work wrong`);
      if (stats.fixed && expectsRefund) check(stats.refundSettled && !stats.disconnectWithRefundPending, `${options.name}: refund not settled before disconnect`);
      checkInfrastructure(stats.forceCleanups === 0, `${options.name}: successful drain forced cleanup`);
    }
    const status = await bounded(clientDone.promise, 'client completed'); stats.status = status;
    check(status === (options.abort ? 0 : options.incrementError ? 503 : (options.hits ?? 1) > 1 ? 429 : options.status ?? 204), `${options.name}: status changed`);
    check(stats.refunds === (expectsRefund ? 1 : 0), `${options.name}: refund behavior changed`);
    stats.releases = work.releases;
    check(stats.releases === 1, `${options.name}: lease leaked/double released`);
    check(options.refundError ? stats.failed : !stats.failed, `${options.name}: refund failure supervision incorrect`);
    if (stats.fixed) {
      assert(savedContext);
      assert.throws(() => savedContext!.beginRefund(), /context has closed/); contextChecks++;
      checkContext(savedContext.leases.size === 0, `${options.name}: settled generation metadata retained`);
    }
    return stats;
  } finally {
    incrementGate.resolve(); refundGate.resolve(); client.destroy(); server.closeAllConnections();
    await bounded(new Promise<void>(resolve => server.close(() => resolve())), 'fixture cleanup');
  }
}

async function cleanupCases() {
  for (const mode of ['maintenance-throws', 'disconnect-throws', 'force-throws', 'cleanup-deadline'] as const) {
    const work = new RequestWork(), app = express(), heldCleanup = deferred(), cleanupStarted = deferred();
    const server = app.listen(0, '127.0.0.1');
    await bounded(new Promise<void>(resolve => server.once('listening', resolve)), `${mode}: listen`);
    let disconnects = 0, forceCleanups = 0, simulatedDatabaseStarts = 0, cleanupCompleted = 0;
    const shutdown = createGracefulShutdown({
      server, work, deadlineMs: mode === 'cleanup-deadline' ? 100 : 2000,
      stopMaintenance() { if (mode === 'maintenance-throws' || mode === 'force-throws') throw new Error('Synthetic maintenance cleanup failure'); },
      async disconnect() {
        disconnects++; cleanupStarted.resolve();
        if (mode === 'disconnect-throws') throw new Error('Synthetic dependency cleanup failure');
        // Both cleanup operations start after idle, without a second action
        // beginning when the first operation eventually settles after deadline.
        await Promise.all([heldCleanup.promise, Promise.resolve().then(() => { simulatedDatabaseStarts++; })]);
        cleanupCompleted++;
      },
      forceCleanup() { forceCleanups++; if (mode === 'force-throws') throw new Error('Synthetic forced cleanup failure'); },
    });
    try {
      const pending = shutdown();
      checkInfrastructure(shutdown() === pending, `${mode}: repeated shutdown promise changed`);
      if (mode === 'cleanup-deadline') {
        await bounded(cleanupStarted.promise, `${mode}: cleanup started`);
        await turn();
        checkInfrastructure(simulatedDatabaseStarts === 1, `${mode}: concurrent cleanup did not start database before deadline`);
      }
      const result = await bounded(pending, `${mode}: result`);
      checkInfrastructure(result.status === 'failed' && result.reason === (mode === 'cleanup-deadline' ? 'deadline' : 'cleanup'), `${mode}: failed outcome changed`);
      checkInfrastructure(forceCleanups === 1, `${mode}: actual force callback not invoked exactly once`);
      checkInfrastructure(disconnects === (mode === 'maintenance-throws' || mode === 'force-throws' ? 0 : 1), `${mode}: dependency cleanup count changed`);
      heldCleanup.resolve(); await turn(); await turn();
      checkInfrastructure(forceCleanups === 1 && shutdown() === pending, `${mode}: late cleanup changed settled shutdown`);
      checkInfrastructure(simulatedDatabaseStarts === (mode === 'cleanup-deadline' ? 1 : 0), `${mode}: database action began after failed result`);
      checkInfrastructure(cleanupCompleted === (mode === 'cleanup-deadline' ? 1 : 0), `${mode}: held cleanup did not finish as expected`);
    } finally {
      heldCleanup.resolve(); server.closeAllConnections();
      await bounded(new Promise<void>(resolve => server.close(() => resolve())), `${mode}: cleanup fixture`);
    }
  }
}

async function dependencyReadinessCases() {
  const work = new RequestWork(), app = express();
  let dependencyReady = false, dependencyChecks = 0;
  app.get('/readyz', readinessHandler(work, () => { dependencyChecks++; return dependencyReady; }));
  app.get('/legacy-readyz', readinessHandler(work));
  const server = app.listen(0, '127.0.0.1');
  await bounded(new Promise<void>(resolve => server.once('listening', resolve)), 'readiness listen');
  const address = server.address(); assert(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  try {
    const unavailable = await fetch(url + '/readyz', { signal: AbortSignal.timeout(2000) });
    checkInfrastructure(unavailable.status === 503 && (await unavailable.json() as { status: string }).status === 'unavailable', 'Dependency failure remained ready');
    checkInfrastructure(unavailable.headers.get('cache-control') === 'private, no-store' && unavailable.headers.get('retry-after') === '5', 'Dependency readiness denial lacks bounded retry/no-store');
    const legacy = await fetch(url + '/legacy-readyz', { signal: AbortSignal.timeout(2000) });
    checkInfrastructure(legacy.status === 200 && (await legacy.json() as { status: string }).status === 'ready', 'Legacy readiness default changed');
    dependencyReady = true;
    const ready = await fetch(url + '/readyz', { signal: AbortSignal.timeout(2000) });
    checkInfrastructure(ready.status === 200 && (await ready.json() as { status: string }).status === 'ready', 'Recovered dependency did not become ready');
    checkInfrastructure(ready.headers.get('cache-control') === 'private, no-store' && !ready.headers.has('retry-after'), 'Ready response cached or retained stale retry');
    const beforeDrain = dependencyChecks;
    work.startDraining();
    const draining = await fetch(url + '/readyz', { signal: AbortSignal.timeout(2000) });
    checkInfrastructure(draining.status === 503 && (await draining.json() as { status: string }).status === 'draining', 'Drain readiness state changed');
    checkInfrastructure(dependencyChecks === beforeDrain && draining.headers.get('retry-after') === '5', 'Draining unnecessarily checked dependency or lost retry');
  } finally {
    server.closeAllConnections();
    await bounded(new Promise<void>(resolve => server.close(() => resolve())), 'readiness fixture cleanup');
  }
}

async function skippedQuotaCases() {
  let increments = 0;
  const actions = createSensitiveActionLimits(1500, { mutations: 3, documents: 3, reports: 3 }, () => ({
    localKeys: true,
    async increment() { increments++; throw new QuotaUnavailable('not-ready'); },
    decrement() {}, resetKey() {},
  }));
  const pass: express.RequestHandler = (_request, _response, next) => next();
  const runtime: QuotaRuntime = {
    mode: 'memory', isReady: false,
    middleware: { auth: pass, login: pass, session: pass, mfa: pass, upload: pass, mutation: actions.mutation, documents: actions.documents, reports: actions.reports },
    async start() {}, async close() {}, destroy() {},
  };
  const makeApp = (value?: QuotaRuntime) => {
    const app = express();
    // Fixed synthetic actor exists only in this env/ORM-free unit harness.
    app.use((request, _response, next) => {
      request.auth = { userId: 'fixture-actor', sessionId: 'fixture-session', sessionVersion: 0, roles: [], user: { id: 'fixture-actor', fullName: 'Quota fixture', email: 'quota@example.invalid', status: 'ACTIVE', roles: [], eventRoles: [] } };
      next();
    });
    if (value) app.use(bindQuotaRuntime(value));
    const operations = express.Router(); operations.use(delegateQuota('mutation')); operations.all('/action', (_request, response) => response.sendStatus(204));
    const recovery = express.Router(); recovery.use(delegateQuota('mutation')); recovery.all('/action', (_request, response) => response.sendStatus(204));
    app.use('/api/fixture', operations); app.use('/api/auth', recovery); app.use(quotaErrorHandler);
    return app;
  };
  const otherRuntime: QuotaRuntime = { ...runtime, middleware: { ...runtime.middleware, mutation: (_request, response) => { response.sendStatus(202); } } };
  const servers = [makeApp(runtime), makeApp(otherRuntime), makeApp()].map(app => app.listen(0, '127.0.0.1'));
  await bounded(Promise.all(servers.map(server => new Promise<void>(resolve => server.once('listening', resolve)))), 'quota binding listen');
  const urls = servers.map(server => { const address = server.address(); assert(address && typeof address !== 'string'); return `http://127.0.0.1:${address.port}`; });
  const request = async (index: number, method: string, route = '/api/fixture/action') => {
    const response = await fetch(urls[index]! + route, { method, signal: AbortSignal.timeout(2000) }); await response.arrayBuffer(); return response;
  };
  try {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) checkInfrastructure((await request(0, method)).status === 204, `${method}: unavailable quota blocked skipped read`);
    checkInfrastructure((await request(0, 'PATCH', '/api/auth/action')).status === 204, 'Unavailable operational quota blocked auth/recovery skip');
    checkInfrastructure(increments === 0, 'Skipped request attempted unavailable store increment');
    const blocked = await request(0, 'PATCH');
    checkInfrastructure(blocked.status === 503 && increments === 1, 'Unavailable consuming action escaped store guard');
    checkInfrastructure(blocked.headers.get('retry-after') === '1' && blocked.headers.get('cache-control') === 'private, no-store', 'Quota denial lost safe retry/cache headers');
    checkInfrastructure((await request(1, 'GET')).status === 202 && (await request(0, 'GET')).status === 204, 'Second app replaced first response binding');
    checkInfrastructure((await request(2, 'GET')).status === 503, 'Missing app quota binding accepted request');
  } finally {
    await Promise.all(servers.map(async server => { server.closeAllConnections(); await bounded(new Promise<void>(resolve => server.close(() => resolve())), 'quota binding cleanup'); }));
  }
}

async function main() {
  const expressVersion = JSON.parse(await readFile(require.resolve('express/package.json'), 'utf8')).version;
  const limiterVersion = JSON.parse(await readFile(path.resolve(path.dirname(require.resolve('express-rate-limit')), '../package.json'), 'utf8')).version;
  check(expressVersion === '5.3.0', 'Unexpected installed Express version');
  check(limiterVersion === '8.7.1', 'Unexpected installed ERL version');
  checkContext(getQuotaRequestContext() === undefined, 'Unexpected context outside wrapped request');
  assert.throws(() => requireQuotaRequestContext(), /context is unavailable/); contextChecks++;
  const failures: unknown[] = [];
  const onUnhandled = (reason: unknown) => failures.push(reason);
  process.on('unhandledRejection', onUnhandled);
  const cases: Options[] = [
    { name: 'negative-invocation-only', fixed: false, holdRefund: true },
    { name: 'fixed-held-refund', holdRefund: true },
    { name: 'finish-during-held-increment', holdIncrement: true, finishDuringIncrement: true, holdRefund: true },
    { name: 'abort-during-held-increment', holdIncrement: true, abort: true },
    { name: 'increment-error', incrementError: true },
    { name: 'over-quota-429', hits: 2 },
    { name: 'failed-login-401', status: 401 },
    { name: 'expired-reset-time', expired: true },
    { name: 'supervised-refund-failure', refundError: true },
    { name: 'refund-shutdown-deadline', holdRefund: true, deadline: true },
  ];
  const results = [];
  try {
    for (const options of cases) results.push(await scenario(options));
    await cleanupCases();
    await dependencyReadinessCases();
    await skippedQuotaCases();
    await turn(); check(failures.length === 0, 'Detached refund generated unhandled rejection');
    check(!Object.keys(require.cache).some(filename => /[\\/](@prisma|\.prisma|dotenv)[\\/]|[\\/]backend[\\/]src[\\/](app|config[\\/]env)\.[tj]s$/.test(filename)), 'Application/environment/ORM module loaded');
    const report = { checks, contextChecks, infrastructureChecks, cases: results, scope: 'Actual Express/ERL and RequestWork/quota-request-work/delegates/readiness; fake bounded local timing/unavailable stores only. No Valkey/shared-state/persistence/capacity acceptance.', versions: { node: process.version, express: expressVersion, expressRateLimit: limiterVersion } };
    if (process.env.VERIFY_QUOTA_LIFECYCLE_REPORT) await writeFile(path.resolve(process.env.VERIFY_QUOTA_LIFECYCLE_REPORT), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ checks, contextChecks, infrastructureChecks, cases: results.length, result: 'passed' }));
  } finally { process.off('unhandledRejection', onUnhandled); }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });

