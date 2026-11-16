import path from 'node:path';
import { isIP } from 'node:net';
import { journeys, model } from './workload-model.mjs';

// Pure structural contracts only. No file, environment, socket, ORM or process
// access occurs here. A trusted descriptor is an input from a later orchestrator,
// not proof supplied by a request, and does not replace live ownership checks.
const fail = code => { throw Object.assign(new Error('Phase 2 contract rejected'), { code }); };
const insist = (value, code) => { if (!value) fail(code); };
const integer = (value, min = 0, max = Number.MAX_SAFE_INTEGER, code = 'integer') => {
  insist(Number.isSafeInteger(value) && value >= min && value <= max, code); return value;
};
const object = (value, fields, code = 'fields') => {
  insist(value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype, code);
  const descriptors = Object.getOwnPropertyDescriptors(value);
  insist(Object.keys(descriptors).every(key => fields.includes(key) && Object.hasOwn(descriptors[key], 'value')), code);
  return value;
};
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const id = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
const q = (n, d = 1n) => { n = BigInt(n); d = BigInt(d); insist(d > 0n && n >= 0n, 'rational'); const g = gcd(n, d); return [n / g, d / g]; };
const add = (a, b) => q(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
const mul = (a, b) => q(a[0] * b[0], a[1] * b[1]);
const div = (a, n) => q(a[0], a[1] * BigInt(n));
const jsonQ = a => ({ numerator: String(a[0]), denominator: String(a[1]) });
const floor = a => Number(a[0] / a[1]);
const ceil = a => Number((a[0] + a[1] - 1n) / a[1]);
const decimal = value => {
  insist(Number.isFinite(value) && value >= 0 && /^\d+(?:\.\d+)?$/.test(String(value)), 'rational');
  const [whole, tail = ''] = String(value).split('.'); return q(BigInt(whole + tail), 10n ** BigInt(tail.length));
};
const fraction = value => {
  object(value, ['numerator', 'denominator'], 'rational');
  insist(/^\d{1,12}$/.test(value.numerator) && /^[1-9]\d{0,11}$/.test(value.denominator), 'rational');
  return q(value.numerator, value.denominator);
};
const maximum = (a, b) => a[0] * b[1] >= b[0] * a[1] ? a : b;
const one = q(1), percent = n => q(n, 100);
const modeledProfiles = new Map([['public', 0], ['student-login', 3], ['mfa-login', 4], ['reports', 5]]);
const profiles = ['public', 'mixed', 'student-login', 'mfa-login', 'finance', 'uploads', 'reports', 'browser-pdf'];
const schedules = ['smoke', 'baseline', 'ramp', 'spike', 'soak', 'breakpoint'];
const sourceFields = ['modelSha256', 'sourceSha256', 'sources', 'allocation', 'sessionCalendar', 'issuedSessions', 'calibrationSha256', 'passingBaselineSha256', 'highestPassingFraction'];
const allocations = Object.freeze([
  ['backend-a', 200, 268435456], ['backend-b', 200, 268435456], ['frontend', 150, 536870912],
  ['postgres', 750, 805306368], ['pooler', 150, 67108864], ['quota', 250, 134217728], ['scanner', 300, 1610612736],
]);

function phasesFor(schedule, sourceIdentity, profile) {
  const phases = [], hold = (label, seconds, rate) => phases.push({ label, seconds, from: rate, to: rate });
  const ramp = (label, seconds, from, to) => phases.push({ label, seconds, from, to });
  // Smoke: one serial journey per scenario; read-only scripts then run 60s at an absolute 1 journey/s.
  if (schedule === 'smoke') {
    phases.push({ label: 'one-iteration-smoke', seconds: null, iterations: 1 });
    if (profile === 'public') phases.push({ label: 'read-only-smoke', seconds: 60, absolutePerSecond: one });
    return phases;
  }
  if (schedule === 'baseline') { hold('warmup', 300, percent(1)); hold('steady', 900, percent(1)); hold('recovery', 300, percent(1)); }
  if (schedule === 'ramp') {
    let previous = percent(1);
    for (const level of [5, 10, 25, 50, 100]) { const next = percent(level); ramp(`transition-${level}`, 120, previous, next); hold(`steady-${level}`, 900, next); previous = next; }
    hold('recovery', 300, percent(1));
  }
  if (schedule === 'spike') { hold('warmup', 300, percent(10)); ramp('spike-rise', 30, percent(10), one); hold('spike', 120, one); ramp('spike-return', 30, one, percent(10)); hold('recovery', 600, percent(10)); }
  if (schedule === 'soak' || schedule === 'breakpoint') {
    insist(digest(sourceIdentity.passingBaselineSha256), 'measured-prerequisite');
    const passing = fraction(sourceIdentity.highestPassingFraction);
    insist(passing[0] > 0n && passing[0] <= passing[1], 'measured-prerequisite');
    if (schedule === 'soak') { hold('warmup', 300, passing); hold('soak', 7200, passing); hold('recovery', 600, percent(1)); }
    else {
      let previous = passing, elapsed = 0;
      for (let next = add(previous, percent(10)); next[0] <= 2n * next[1] && elapsed + 1020 <= 14400; next = add(previous, percent(10))) {
        ramp(`breakpoint-transition-${elapsed}`, 120, previous, next); hold(`breakpoint-hold-${elapsed}`, 900, next); elapsed += 1020; previous = next;
      }
    }
  }
  return phases;
}

export function validateSessionCalendar(events, sources) {
  insist(Array.isArray(sources) && sources.length > 0 && sources.length <= 10000 && new Set(sources).size === sources.length && sources.every(s => typeof s === 'string' && isIP(s) === 4), 'sources');
  insist(Array.isArray(events) && events.length <= 100000, 'session-calendar');
  const counters = new Map(), accountEnds = new Map(); let sessionAttempts = 0, mfaAttempts = 0, lastTime = -1;
  for (const event of events) {
    object(event, ['atMs', 'endMs', 'source', 'kind', 'account']);
    const at = integer(event.atMs, 0, 14400000, 'session-calendar');
    insist(at >= lastTime, 'session-calendar'); lastTime = at;
    insist(sources.includes(event.source), 'sources');
    insist(['refresh', 'logout', 'mfa'].includes(event.kind) && typeof event.account === 'string' && /^fixture-[a-zA-Z0-9-]{1,64}$/.test(event.account), 'session-calendar');
    const policy = event.kind === 'mfa' ? 'mfa' : 'session', limit = policy === 'mfa' ? 200 : 30;
    const key = `${policy}:${event.source}`, times = counters.get(key) ?? [];
    while (times.length && times[0] <= at - 900000) times.shift();
    insist(times.length < limit, `${policy}-budget`); times.push(at); counters.set(key, times);
    if (policy === 'session') {
      const end = event.endMs === undefined ? at : integer(event.endMs, at, 14400000, 'session-calendar');
      insist(at >= (accountEnds.get(event.account) ?? -1), 'session-overlap'); accountEnds.set(event.account, end); sessionAttempts++;
    } else mfaAttempts++;
  }
  return { sessionAttempts, mfaAttempts, sourceIdentities: sources.length, topologyVerified: false, windowMs: 900000 };
}

export function maintenanceSourceMinimum(accounts) { return Math.ceil(integer(accounts, 0, 100000000, 'allocation') / 30); }

export function validateRegistrationReservations(pairs, requiredStarts) {
  integer(requiredStarts, 0, 1000000, 'registration-pairs');
  insist(Array.isArray(pairs) && pairs.length >= requiredStarts && pairs.length <= 1000000, 'registration-pairs');
  const seen = new Set();
  for (const pair of pairs) {
    object(pair, ['participant', 'event']);
    insist([pair.participant, pair.event].every(value => typeof value === 'string' && /^fixture-[a-zA-Z0-9-]{1,64}$/.test(value)), 'registration-pairs');
    const key = `${pair.participant}:${pair.event}`; insist(!seen.has(key), 'registration-pairs'); seen.add(key);
  }
  return pairs.length;
}

export function deriveSchedule({ users, profile, schedule, sourceIdentity }) {
  integer(users, 1, 100000000, 'users'); insist(profiles.includes(profile), 'profile'); insist(schedules.includes(schedule), 'schedule');
  object(sourceIdentity, sourceFields);
  insist(digest(sourceIdentity.modelSha256) && digest(sourceIdentity.sourceSha256) && digest(sourceIdentity.calibrationSha256), 'source-identity');
  const calendar = validateSessionCalendar(sourceIdentity.sessionCalendar, sourceIdentity.sources);
  insist(profile === 'mixed' || modeledProfiles.has(profile), 'unmodeled-profile');
  const current = model(users);
  const selected = profile === 'mixed' ? current.mixedPeak.cohorts : [current.individualTargets[modeledProfiles.get(profile)]];
  object(sourceIdentity.allocation, journeys.map(j => j.id), 'allocation');
  const phases = phasesFor(schedule, sourceIdentity, profile), peak = phases.filter(x => x.from).reduce((p, x) => maximum(p, maximum(x.from, x.to)), q(0));
  const totals = selected.map(row => ({ row, cumulative: q(0), integerStarts: 0 }));
  const fullRps = selected.reduce((sum, row) => add(sum, mul(div(mul(q(users), decimal(row.activeFraction)), row.cycleSeconds), q(journeys.find(j => j.id === row.journey).requests.length))), q(0));
  const output = phases.map(phase => {
    let apiRps = q(0);
    const scenarios = totals.map(total => {
      const { row } = total, journey = journeys.find(j => j.id === row.journey);
      const allocation = object(sourceIdentity.allocation[row.journey], ['accounts', 'maxVus', 'reservedRegistrationPairs'], 'allocation');
      integer(allocation.accounts, 0, 100000000, 'allocation'); integer(allocation.maxVus, 1, 100000, 'allocation');
      const active = mul(q(users), decimal(row.activeFraction)), peakActive = mul(active, peak);
      insist(allocation.accounts >= (row.journey === 'public-publication' ? 0 : Math.max(1, ceil(peakActive))), 'allocation');
      if (phase.iterations) {
        const priorStarts = total.integerStarts; total.cumulative = add(total.cumulative, q(phase.iterations)); total.integerStarts = floor(total.cumulative);
        return { journey: row.journey, executor: 'per-vu-iterations', requestsPerIteration: journey.requests.length, activeEquivalents: null,
          allocatedFixtureAccounts: allocation.accounts, maxVus: 1, vus: 1, iterations: phase.iterations, timeUnitSeconds: null, rate: null, rationalRatePer600s: null,
          expectedIterations: jsonQ(q(phase.iterations)), integerStarts: total.integerStarts - priorStarts, observedUsers: null };
      }
      const baseRate = div(active, row.cycleSeconds), endRate = phase.absolutePerSecond ?? mul(baseRate, phase.to), unitRate = mul(endRate, q(600));
      const timeUnitSeconds = Number(600n * unitRate[1]), rate = Number(unitRate[0]);
      integer(timeUnitSeconds, 1, 1000000000, 'rate-resolution'); integer(rate, 1, Number.MAX_SAFE_INTEGER, 'rate-resolution');
      const expected = phase.absolutePerSecond ? mul(endRate, q(phase.seconds)) : mul(mul(baseRate, div(add(phase.from, phase.to), 2)), q(phase.seconds));
      const priorStarts = total.integerStarts; total.cumulative = add(total.cumulative, expected); total.integerStarts = floor(total.cumulative);
      apiRps = add(apiRps, mul(endRate, q(journey.requests.length)));
      const constant = phase.absolutePerSecond || (phase.from[0] === phase.to[0] && phase.from[1] === phase.to[1]);
      return { journey: row.journey, executor: constant ? 'constant-arrival-rate' : 'ramping-arrival-rate', requestsPerIteration: journey.requests.length,
        activeEquivalents: phase.absolutePerSecond ? null : jsonQ(mul(active, phase.to)), allocatedFixtureAccounts: allocation.accounts, maxVus: allocation.maxVus,
        timeUnitSeconds, rate, rationalRatePer600s: jsonQ(unitRate),
        expectedIterations: jsonQ(expected), integerStarts: total.integerStarts - priorStarts, observedUsers: null };
    });
    const fraction = value => value ? jsonQ(value) : null;
    return { label: phase.label, seconds: phase.seconds, fromFraction: fraction(phase.from), toFraction: fraction(phase.to), apiRps: phase.iterations ? null : jsonQ(apiRps), scenarios };
  });
  // One source IP admits 200 MFA attempts per 900s (2/9 per second); one attempt per completion is the arithmetic minimum.
  const mfa = selected.find(row => row.journey === 'enrolled-mfa-login');
  const mfaDemand = mfa ? div(q(users), mfa.cycleSeconds) : q(0), mfaCeiling = q(200, 900);
  const mfaSources = q(mfaDemand[0] * mfaCeiling[1], mfaDemand[1] * mfaCeiling[0]);
  const mfaFull = ceil(mfaSources), mfaPeak = Math.max(mfa ? 1 : 0, ceil(mul(mfaSources, peak)));
  // Conditional maintenance bound: every authenticated full-target identity kept live with one refresh per 900s,
  // sharing 30 session requests/IP/900s with logout. The declared calendar is validated separately and exactly.
  const authenticated = selected.filter(row => row.journey !== 'public-publication').reduce((sum, row) => sum + ceil(mul(q(users), decimal(row.activeFraction))), 0);
  const refreshSources = maintenanceSourceMinimum(authenticated);
  for (const total of totals) if (total.row.journey === 'event-registration-and-fee-evidence') {
    const reserved = sourceIdentity.allocation[total.row.journey].reservedRegistrationPairs;
    insist(Number.isSafeInteger(reserved) && reserved >= total.integerStarts, 'registration-pairs');
  }
  return { schemaVersion: 1, status: 'assumption-derived', capacityValidated: false, executionAllowed: false, observedUsers: null,
    usersActiveEquivalentTarget: users, modelSha256: sourceIdentity.modelSha256, profile, schedule,
    fullTargetApiRps: jsonQ(fullRps), cohorts: selected.map(row => ({ journey: row.journey, activeFullTarget: jsonQ(mul(q(users), decimal(row.activeFraction))), cycleSeconds: row.cycleSeconds })),
    phases: output,
    totals: totals.map(({ row, cumulative, integerStarts }) => ({ journey: row.journey, expectedIterations: jsonQ(cumulative), integerStarts, remainder: jsonQ(q(cumulative[0] % cumulative[1], cumulative[1])) })),
    admission: { mfaSingleSourceCeilingPerSecond: jsonQ(mfaCeiling), mfaModeledFullTargetPerSecond: jsonQ(mfaDemand),
      mfaSourceMinimumFullTarget: mfaFull, mfaSourceMinimumAtPeak: mfaPeak, feasible: sourceIdentity.sources.length >= mfaPeak,
      refresh: { condition: 'all-authenticated-identities-live-one-refresh-per-900s', authenticatedIdentitiesFullTarget: authenticated,
        requestsPerSecond: jsonQ(q(authenticated, 900)), sourceMinimumLowerBound: refreshSources, feasibleAtFullTarget: sourceIdentity.sources.length >= refreshSources },
      calendar, topologyVerified: false },
    limitations: ['No live targets or fixture ownership verified', 'Finite-window fractional arrivals carried cumulatively; terminal remainder is unoffered', 'Fixture accounts and VU caps are declared allocations, not observed users', 'Readiness, latency, actual arrival supply and refresh-cookie behavior are unmeasured'] };
}

function origin(value, code = 'target') {
  insist(typeof value === 'string', code); let url;
  try { url = new URL(value); } catch { fail(code); }
  insist(['http:', 'https:'].includes(url.protocol) && url.hostname === '127.0.0.1' && url.username === '' && url.password === '' && url.search === '' && url.hash === '' && url.pathname === '/' && value === url.origin, code);
  const port = Number(url.port); integer(port, 1024, 65535, code);
  insist(![3000, 4000].includes(port), code); // Default owner application ports are never load targets.
  return url.origin;
}
function targets(value) {
  insist(Array.isArray(value) && value.length > 0 && value.length <= 3, 'target');
  const names = new Set(), origins = new Set();
  for (const target of value) { object(target, ['name', 'origin']); insist(['backend-a', 'backend-b', 'frontend'].includes(target.name) && !names.has(target.name), 'target'); names.add(target.name); const url = origin(target.origin); insist(!origins.has(url), 'target'); origins.add(url); }
  return value;
}
export function validateRedirect(fromOrigin, location, ownedDescriptor) {
  origin(fromOrigin, 'redirect'); insist(typeof location === 'string' && location.length <= 2000 && !/[\s\\]/.test(location), 'redirect');
  insist(ownedDescriptor?.kind === 'trusted_orchestrator_owned_descriptor' && targets(ownedDescriptor.targets).some(t => t.origin === fromOrigin), 'redirect');
  let destination; try { destination = new URL(location, fromOrigin); } catch { fail('redirect'); }
  insist(destination.origin === fromOrigin && !destination.username && !destination.password && !destination.hash, 'redirect');
  return destination.href;
}
function workspacePaths(request, repositoryRoot) {
  insist(typeof repositoryRoot === 'string' && path.isAbsolute(repositoryRoot), 'path');
  for (const value of [request.workspace, request.fixture]) {
    insist(typeof value === 'string' && path.isAbsolute(value) && !/[\x00-\x1f%]/.test(value) && !value.split(/[\\/]/).includes('..') && !/:(?![\\/])/.test(value), 'path');
  }
  const base = path.join(repositoryRoot, '.cache/scalability'), relative = path.relative(base, request.workspace);
  insist(/^verification-workspace-[a-f0-9]{32}$/.test(relative), 'path');
  const fixtureRelative = path.relative(request.workspace, request.fixture).replaceAll('\\', '/');
  insist(/^\.cache\/scalability\/mu_scale_[a-f0-9]{32}\/fixture\.json$/.test(fixtureRelative), 'path');
}
function resources(value, descriptor) {
  object(value, ['parentCpuMilli', 'parentMemoryBytes', 'services']);
  insist(value.parentCpuMilli === 2000 && value.parentMemoryBytes === 4000000000 && Array.isArray(value.services) && value.services.length === allocations.length, 'resources');
  let cpu = 0, memory = 0; const seen = new Set();
  for (const service of value.services) {
    object(service, ['name', 'cpuMilli', 'memoryBytes', 'image', 'extraSwapBytes']);
    const expected = allocations.find(a => a[0] === service.name);
    insist(expected && !seen.has(service.name) && service.cpuMilli === expected[1] && service.memoryBytes === expected[2] && service.extraSwapBytes === 0, 'resources');
    insist(typeof service.image === 'string' && /^sha256:[a-f0-9]{64}$/.test(service.image), 'resources');
    insist(descriptor.imageIds.some(x => x.name === service.name && x.image === service.image), 'ownership');
    seen.add(service.name); cpu += service.cpuMilli; memory += service.memoryBytes;
  }
  insist(cpu <= value.parentCpuMilli && memory <= value.parentMemoryBytes, 'resources');
  return { parentCpuMilli: value.parentCpuMilli, parentMemoryBytes: value.parentMemoryBytes, cpuMilli: cpu, memoryBytes: memory, memoryHeadroomBytes: value.parentMemoryBytes - memory };
}
const runtimeSettings = { nodeEnv: 'production', quotaStore: 'valkey', bcryptRounds: 12, scannerEnforced: true, accessTtlSeconds: 900, refreshTtlSeconds: 604800,
  trustProxyHops: 0, cookiesSecure: true, noCookiesReset: true, sessionIpLimit: 30, mfaIpLimit: 200, windowMs: 900000, uploadsPerAccount: 30, mutationsPerAccount: 240, documentsPerAccount: 120, reportsPerAccount: 5 };
function runtime(value, expectedAccounts, mode) {
  object(value, [...Object.keys(runtimeSettings), 'hashRounds']);
  // Capacity requires the exact production-equivalent settings; functional runs are typed but labeled functional-only.
  if (mode === 'capacity') insist(Object.entries(runtimeSettings).every(([key, expected]) => value[key] === expected), 'runtime');
  else insist(Object.entries(runtimeSettings).every(([key, expected]) => typeof value[key] === typeof expected && (typeof expected !== 'number' || Number.isSafeInteger(value[key]))) && ['test', 'development', 'production'].includes(value.nodeEnv), 'runtime');
  insist(Array.isArray(value.hashRounds) && value.hashRounds.length > 0 && value.hashRounds.length <= 10, 'runtime');
  let accounts = 0;
  for (const entry of value.hashRounds) { object(entry, ['rounds', 'accounts']); integer(entry.rounds, 4, 14, 'runtime'); integer(entry.accounts, 0, 100000000, 'runtime'); if (mode === 'capacity') insist(entry.rounds === 12, 'runtime'); accounts += entry.accounts; }
  insist(accounts === expectedAccounts, 'runtime');
}
function sessionCoverage(sourceIdentity, accountCount, durationMs) {
  const sessions = sourceIdentity.issuedSessions;
  insist(Array.isArray(sessions) && sessions.length === accountCount && sessions.length <= 100000, 'session-coverage');
  const states = new Map();
  for (const session of sessions) {
    object(session, ['account', 'source', 'issuedAtMs', 'accessExpiresAtMs', 'refreshExpiresAtMs']);
    insist(typeof session.account === 'string' && /^fixture-[a-zA-Z0-9-]{1,64}$/.test(session.account) && !states.has(session.account) && sourceIdentity.sources.includes(session.source), 'session-coverage');
    integer(session.issuedAtMs, -604800000, 0, 'session-coverage');
    insist(session.accessExpiresAtMs === session.issuedAtMs + 900000 && session.refreshExpiresAtMs === session.issuedAtMs + 604800000 && session.accessExpiresAtMs > 0, 'session-coverage');
    states.set(session.account, { ...session });
  }
  for (const event of sourceIdentity.sessionCalendar) {
    if (event.kind === 'mfa') continue;
    const state = states.get(event.account);
    insist(state && event.source === state.source && event.kind === 'refresh' && Number.isSafeInteger(event.endMs) && event.endMs > event.atMs && event.atMs >= 0 && event.endMs < state.accessExpiresAtMs && event.endMs < state.refreshExpiresAtMs, 'session-coverage');
    state.accessExpiresAtMs = event.endMs + 900000; state.refreshExpiresAtMs = event.endMs + 604800000;
  }
  insist([...states.values()].every(state => state.accessExpiresAtMs >= durationMs && state.refreshExpiresAtMs >= durationMs), 'session-coverage');
  return { status: 'declared-calendar-covered', accounts: accountCount, durationMs, actualCookiesVerified: false };
}
const canonicalRoute = route => route.length > 1 ? route.replace(/\/$/, '') : route;
export function validateTransportRoutes(requests, inventoryRoutes) {
  insist(Array.isArray(requests) && requests.length > 0 && Array.isArray(inventoryRoutes) && inventoryRoutes.length > 0, 'route');
  insist(inventoryRoutes.every(r => typeof r?.method === 'string' && typeof r?.path === 'string'), 'route');
  const known = new Set(inventoryRoutes.map(r => `${r.method} ${canonicalRoute(r.path)}`));
  for (const request of requests) insist(typeof request?.method === 'string' && typeof request?.route === 'string' && known.has(`${request.method} ${canonicalRoute(request.route)}`), 'route');
  return requests.length;
}

// Only the local engine endpoints are accepted; remote/TCP/SSH contexts and named contexts are refused.
const localDockerEndpoints = ['npipe:////./pipe/docker_engine', 'unix:///var/run/docker.sock'];
// Child processes receive only these inherited keys; application, database, Docker and Node option variables are refused.
const childEnvironmentAllowlist = ['PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP'];
const requiredProofs = ['workspace-copy', 'backend-build', 'images'];
function proofs(request, descriptor) {
  insist(id(request.artifactGenerationId) && descriptor.artifactGenerationId === request.artifactGenerationId, 'artifact-generation');
  insist(Array.isArray(descriptor.proofs) && descriptor.proofs.length <= requiredProofs.length, 'missing-proof');
  const kinds = new Set();
  for (const proof of descriptor.proofs) {
    object(proof, ['kind', 'generationId', 'sha256'], 'missing-proof');
    insist(requiredProofs.includes(proof.kind) && !kinds.has(proof.kind) && digest(proof.sha256), 'missing-proof'); kinds.add(proof.kind);
  }
  insist(requiredProofs.every(kind => kinds.has(kind)), 'missing-proof');
  // Each proof must belong to this exact artifact generation; earlier suite/app/image results cannot be stitched in.
  insist(descriptor.proofs.every(proof => proof.generationId === request.artifactGenerationId), 'artifact-generation');
}

export function validateRunRequest(request, context) {
  object(request, ['schemaVersion', 'purpose', 'runId', 'mode', 'users', 'profile', 'schedule', 'sourceIdentity', 'workspace', 'fixture', 'sourceSha256', 'dependencySha256', 'buildSha256', 'datasetSha256', 'ownershipId', 'artifactGenerationId', 'targets', 'redirectPolicy', 'dockerEndpoint', 'childEnvironmentKeys', 'resources', 'runtime']);
  insist(request.schemaVersion === 1 && request.purpose === 'phase2_structural_request' && id(request.runId) && ['capacity', 'functional'].includes(request.mode), 'request');
  insist(profiles.includes(request.profile), 'profile');
  // No default target, descriptor or credential lookup: a trusted orchestrator must inject the owned descriptor.
  const descriptor = context?.ownedDescriptor;
  insist(descriptor?.kind === 'trusted_orchestrator_owned_descriptor' && descriptor.liveChecksRequired === true, 'ownership');
  workspacePaths(request, context.repositoryRoot); targets(request.targets);
  insist(request.redirectPolicy === 'manual-same-origin', 'redirect');
  insist(localDockerEndpoints.includes(request.dockerEndpoint), 'docker-context');
  insist(Array.isArray(request.childEnvironmentKeys) && request.childEnvironmentKeys.length <= childEnvironmentAllowlist.length && new Set(request.childEnvironmentKeys).size === request.childEnvironmentKeys.length
    && request.childEnvironmentKeys.every(key => childEnvironmentAllowlist.includes(key)), 'environment');
  object(request.sourceIdentity, sourceFields);
  insist(request.sourceIdentity.modelSha256 === descriptor.modelSha256 && digest(descriptor.modelSha256), 'model-identity');
  proofs(request, descriptor);
  for (const key of ['runId', 'ownershipId', 'workspace', 'fixture', 'sourceSha256', 'dependencySha256', 'buildSha256', 'datasetSha256']) insist(request[key] === descriptor[key], 'ownership');
  for (const key of ['sourceSha256', 'dependencySha256', 'buildSha256', 'datasetSha256']) insist(digest(request[key]), 'ownership');
  insist(request.sourceIdentity.sourceSha256 === request.sourceSha256 && JSON.stringify(request.targets) === JSON.stringify(targets(descriptor.targets)), 'ownership');
  insist(Array.isArray(descriptor.imageIds) && descriptor.imageIds.length === allocations.length, 'ownership');
  const envelope = resources(request.resources, descriptor);
  validateTransportRoutes(journeys.flatMap(j => j.requests), context.routeInventory);
  const schedule = deriveSchedule(request);
  insist(schedule.admission.feasible, 'admission');
  const accountCount = schedule.phases[0].scenarios.reduce((sum, row) => sum + row.allocatedFixtureAccounts, 0);
  runtime(request.runtime, accountCount, request.mode);
  if (request.mode === 'capacity') insist(request.targets.every(target => target.origin.startsWith('https:')), 'runtime');
  const durationMs = schedule.phases.reduce((sum, phase) => sum + (phase.seconds ?? 0) * 1000, 0);
  const coverage = sessionCoverage(request.sourceIdentity, accountCount, durationMs);
  return { status: 'structure-validated', evidenceClass: request.mode === 'capacity' ? 'capacity-candidate' : 'functional-only',
    capacityValidated: false, executionAllowed: false, liveOwnershipVerified: false, runId: request.runId, envelope, schedule, sessionCoverage: coverage,
    requiredLiveChecks: ['physical-path-and-workspace-bytes', 'no-symlink-or-junction-escape', 'target-process-and-exclusive-lease', 'local-docker-context-and-clean-environment',
      'immutable-image-and-effective-kernel-limits', 'effective-security-config-and-hash-cost', 'redirect-destination-and-origin', 'source-topology-and-session-expiry-calendar'] };
}

// Shed 429/503 responses are valid offered-load errors; dropped iterations invalidate the run.
export function assessOutcome(value) {
  object(value, ['scheduledIterations', 'startedIterations', 'validOfferedRequests', 'successfulRequests', 'failures', 'droppedIterations', 'semanticFailures']);
  integer(value.scheduledIterations, 1); integer(value.startedIterations); integer(value.validOfferedRequests, 1); integer(value.successfulRequests); integer(value.droppedIterations); integer(value.semanticFailures);
  insist(value.startedIterations + value.droppedIterations === value.scheduledIterations, 'arrival-accounting');
  object(value.failures, ['http429', 'http503', 'network', 'other']);
  const errors = ['http429', 'http503', 'network', 'other'].reduce((sum, key) => sum + integer(value.failures[key]), 0);
  integer(errors); insist(value.successfulRequests + errors === value.validOfferedRequests, 'outcome-accounting');
  return { passed: BigInt(errors) * 100n < BigInt(value.validOfferedRequests) && value.droppedIterations === 0 && value.semanticFailures === 0,
    errors, validOfferedRequests: value.validOfferedRequests, droppedIterations: value.droppedIterations, capacityValidated: false };
}
const runnerActions = new Map([['contracts', null], ['prepare', '--request-file'], ['run', '--manifest'], ['summarize', '--manifest'], ['cleanup', '--manifest']]);
// Public output is rebuilt from allowlisted status/count/code/action fields; nothing else is copied.
export function publicSummary(value) {
  const result = { status: ['passed', 'failed', 'structure-validated', 'refused'].includes(value?.status) ? value.status : 'failed', capacityValidated: false, executionAllowed: false };
  if (Number.isSafeInteger(value?.checks) && value.checks >= 0) result.checks = value.checks;
  if (typeof value?.action === 'string' && runnerActions.has(value.action)) result.action = value.action;
  if (typeof value?.code === 'string' && /^[a-z-]{1,64}$/.test(value.code)) result.code = value.code;
  return result;
}
// Shape-only validation. The path argument is never resolved, opened, stat-ed or returned.
export function validateRunnerCommand(args) {
  insist(Array.isArray(args) && args.length >= 1 && runnerActions.has(args[0]), 'usage');
  const flag = runnerActions.get(args[0]);
  if (flag === null) { insist(args.length === 1, 'usage'); return { action: 'contracts', executionAllowed: false }; }
  insist(args.length === 3 && args[1] === flag && typeof args[2] === 'string' && args[2].length <= 1024 && !/[\x00-\x1f]/.test(args[2]) && path.isAbsolute(args[2]), 'usage');
  return { action: args[0], executionAllowed: false, available: false };
}
