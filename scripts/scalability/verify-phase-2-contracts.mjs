import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { model } from './workload-model.mjs';

// All values below are synthetic structural inputs, never a live target claim.
// No database, application module, environment file, socket or private file is used.
const root = fileURLToPath(new URL('../../', import.meta.url));
const defaultModule = fileURLToPath(new URL('./phase-2-contracts.mjs', import.meta.url));
const direct = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const args = direct ? process.argv.slice(2) : [];
assert(args.length === 0 || args.length === 2 && args[0] === '--module', 'Usage: verify-phase-2-contracts.mjs [--module <temp mutant>/phase-2-contracts.mjs]');
// Mutation candidates live only in a direct system-temp child named phase2-task1-mutant-*.
const moduleFile = args[0] === '--module' ? path.resolve(args[1]) : defaultModule;
if (args[0] === '--module') {
  assert(path.isAbsolute(args[1]) && path.basename(moduleFile) === 'phase-2-contracts.mjs' && path.dirname(path.dirname(moduleFile)) === path.resolve(tmpdir())
    && /^phase2-task1-mutant-[A-Za-z0-9]{6,32}$/.test(path.basename(path.dirname(moduleFile))), 'Mutation module must be a temp-owned phase2-task1-mutant copy');
}
const api = existsSync(moduleFile) ? await import(pathToFileURL(moduleFile).href) : {};
const call = (name, ...values) => { assert.equal(typeof api[name], 'function', `Task 1 interface missing: ${name}`); return api[name](...values); };
const hash = 'a'.repeat(64), runId = 'b'.repeat(32), generationId = 'c'.repeat(32);
const workspace = path.join(root, '.cache/scalability', `verification-workspace-${runId}`);
const fixture = path.join(workspace, '.cache/scalability', `mu_scale_${runId}`, 'fixture.json');
const modelSha256 = createHash('sha256').update(readFileSync(new URL('./workload-model.mjs', import.meta.url))).digest('hex');
const services = [
  ['backend-a', 200, 268435456], ['backend-b', 200, 268435456], ['frontend', 150, 536870912],
  ['postgres', 750, 805306368], ['pooler', 150, 67108864], ['quota', 250, 134217728], ['scanner', 300, 1610612736],
].map(([name, cpuMilli, memoryBytes]) => ({ name, cpuMilli, memoryBytes, image: `sha256:${hash}`, extraSwapBytes: 0 }));
const identity = () => ({ modelSha256, sourceSha256: hash, sources: ['127.0.0.1', '127.0.0.2'],
  allocation: { 'public-publication': { accounts: 0, maxVus: 20 }, 'event-registration-and-fee-evidence': { accounts: 50, maxVus: 20, reservedRegistrationPairs: 250 }, 'event-finance-dashboard': { accounts: 1, maxVus: 1 } },
  sessionCalendar: Array.from({ length: 51 }, (_, i) => ({ atMs: 840000, endMs: 840100, source: `127.0.0.${i % 2 + 1}`, kind: 'refresh', account: `fixture-account-${i}` })),
  issuedSessions: Array.from({ length: 51 }, (_, i) => ({ source: `127.0.0.${i % 2 + 1}`, account: `fixture-account-${i}`, issuedAtMs: 0, accessExpiresAtMs: 900000, refreshExpiresAtMs: 604800000 })), calibrationSha256: hash });
const capacityRuntime = () => ({ nodeEnv: 'production', quotaStore: 'valkey', bcryptRounds: 12, hashRounds: [{ rounds: 12, accounts: 51 }], scannerEnforced: true,
  accessTtlSeconds: 900, refreshTtlSeconds: 604800, trustProxyHops: 0, cookiesSecure: true, noCookiesReset: true,
  sessionIpLimit: 30, mfaIpLimit: 200, windowMs: 900000, uploadsPerAccount: 30, mutationsPerAccount: 240, documentsPerAccount: 120, reportsPerAccount: 5 });
const request = () => ({ schemaVersion: 1, purpose: 'phase2_structural_request', runId, mode: 'capacity', users: 50000,
  profile: 'mixed', schedule: 'baseline', sourceIdentity: identity(), workspace, fixture,
  sourceSha256: hash, dependencySha256: hash, buildSha256: hash, datasetSha256: hash, ownershipId: runId, artifactGenerationId: generationId,
  targets: [{ name: 'backend-a', origin: 'https://127.0.0.1:44300' }, { name: 'backend-b', origin: 'https://127.0.0.1:44301' }],
  redirectPolicy: 'manual-same-origin', dockerEndpoint: 'npipe:////./pipe/docker_engine', childEnvironmentKeys: ['PATH', 'SYSTEMROOT'],
  resources: { parentCpuMilli: 2000, parentMemoryBytes: 4000000000, services: structuredClone(services) }, runtime: capacityRuntime(),
});
const descriptor = () => ({ kind: 'trusted_orchestrator_owned_descriptor', runId, ownershipId: runId, modelSha256,
  workspace, fixture, sourceSha256: hash, dependencySha256: hash, buildSha256: hash, datasetSha256: hash, artifactGenerationId: generationId,
  proofs: ['workspace-copy', 'backend-build', 'images'].map(kind => ({ kind, generationId, sha256: hash })),
  targets: request().targets, imageIds: services.map(s => ({ name: s.name, image: s.image })),
  liveChecksRequired: true });
const context = () => ({ repositoryRoot: root, ownedDescriptor: descriptor(), routeInventory: JSON.parse(readFileSync(new URL('../../docs/scalability/inventory.json', import.meta.url))).routes });
const rational = (n, d = '1') => ({ numerator: String(n), denominator: String(d) });
const big = r => [BigInt(r.numerator), BigInt(r.denominator)];
const derive = (profile, schedule = 'baseline', sourceIdentity = identity(), users = 50000) => call('deriveSchedule', { users, profile, schedule, sourceIdentity });
let checks = 0, failures = 0;
function test(name, fn) { try { fn(); checks++; console.log(JSON.stringify({ test: name, status: 'passed' })); }
  catch (error) { failures++; console.error(JSON.stringify({ test: name, status: 'failed', assertion: error.code === 'ERR_ASSERTION' ? error.message.slice(0, 150) : 'Contract invocation failed' })); } }
function rejected(change, expectedCode, changeContext) {
  const value = request(), ctx = context(); change(value); changeContext?.(ctx);
  assert.throws(() => call('validateRunRequest', value, ctx), error => error.code === expectedCode, `expected refusal ${expectedCode}`);
}
const outcome = () => ({ scheduledIterations: 100, startedIterations: 100, validOfferedRequests: 1000, successfulRequests: 1000,
  failures: { http429: 0, http503: 0, network: 0, other: 0 }, droppedIterations: 0, semanticFailures: 0 });

// Brief-named contracts.
test('mixed_50000_matches_model', () => {
  const s = derive('mixed');
  assert.equal(s.capacityValidated, false); assert.equal(s.observedUsers, null); assert.equal(s.modelSha256, modelSha256);
  // 2250 + 99 + 50*5/60 reads plus 33 writes = 14317/6 = 2386.1666... RPS, displayed 2386.167.
  assert.deepEqual(s.fullTargetApiRps, rational('14317', '6'));
  const [n, d] = big(s.fullTargetApiRps), modeled = model(50000).mixedPeak.apiRps;
  assert(Math.abs(Number(n) / Number(d) - modeled) < 1e-9 && Math.abs(modeled - 2386.1666666666665) < 1e-9);
  assert.equal((Number(n) / Number(d)).toFixed(3), '2386.167');
  assert.deepEqual(s.cohorts.map(c => [c.journey, c.activeFullTarget]), [
    ['public-publication', rational(45000)], ['event-registration-and-fee-evidence', rational(4950)], ['event-finance-dashboard', rational(50)]]);
});
test('independent_targets_not_summed', () => {
  const pub = derive('public');
  assert.deepEqual(pub.fullTargetApiRps, rational(2500)); assert.equal(pub.phases[0].scenarios.length, 1);
  const mixed = derive('mixed');
  assert.deepEqual(mixed.phases[0].scenarios.map(x => x.journey), ['public-publication', 'event-registration-and-fee-evidence', 'event-finance-dashboard']);
  const si = identity(); si.allocation['ordinary-student-login'] = { accounts: 500, maxVus: 20 };
  assert.deepEqual(derive('student-login', 'baseline', si).fullTargetApiRps, rational(500, 3));
  // Mixed cohorts are disjoint shares of the same 50k people: below the all-public envelope, never public + others.
  const [n, d] = big(mixed.fullTargetApiRps); assert(n * 1n < 2500n * d);
  assert.notDeepEqual(mixed.fullTargetApiRps, rational(model(50000).individualTargets.reduce((sum, row) => sum + row.apiRps, 0)));
  for (const profile of ['finance', 'uploads', 'browser-pdf']) assert.throws(() => derive(profile), e => e.code === 'unmodeled-profile');
});
test('mixed_one_percent_600s_counts_4500_99_5', () => {
  const s = derive('mixed');
  assert.deepEqual(s.phases.map(p => p.label), ['warmup', 'steady', 'recovery']);
  assert.deepEqual(s.phases[1].scenarios.map(x => x.rate), [4500, 99, 5]);
  assert(s.phases.every(p => p.scenarios.every(x => x.timeUnitSeconds === 600 && x.executor === 'constant-arrival-rate')));
  assert.equal(s.phases[1].scenarios.reduce((sum, x) => sum + x.rate * x.requestsPerIteration, 0), 14317);
  assert.deepEqual(s.phases[1].apiRps, rational('14317', '600'));
  assert.deepEqual(s.phases[1].scenarios[1].activeEquivalents, rational('99', '2'));
  assert.deepEqual(s.phases[1].scenarios[2].activeEquivalents, rational('1', '2'));
  assert.equal(s.phases[1].scenarios[1].allocatedFixtureAccounts, 50); assert.equal(s.phases[1].scenarios[2].allocatedFixtureAccounts, 1);
  assert(s.phases.every(p => p.scenarios.every(x => Number.isSafeInteger(x.maxVus) && x.maxVus > 0)));
});
test('rational_ramp_phase_carry_has_no_drift', () => {
  const si = identity(); si.allocation['event-registration-and-fee-evidence'].accounts = 4950; si.allocation['event-registration-and-fee-evidence'].reservedRegistrationPairs = 40000; si.allocation['event-finance-dashboard'].accounts = 50;
  for (const schedule of ['ramp', 'spike']) {
    const s = derive('mixed', schedule, si);
    s.phases[0].scenarios.forEach((_, index) => {
      let expected = [0n, 1n], starts = 0;
      for (const phase of s.phases) {
        const [n, d] = big(phase.scenarios[index].expectedIterations); expected = [expected[0] * d + n * expected[1], expected[1] * d];
        starts += phase.scenarios[index].integerStarts;
        const debt = expected[0] - BigInt(starts) * expected[1]; // cumulative expected - integer starts, scaled by expected[1]
        assert(debt >= 0n && debt < expected[1], `${schedule} carry drift at ${phase.label}`);
      }
      const total = s.totals[index]; assert.equal(total.integerStarts, starts);
    });
  }
  const ramp = derive('mixed', 'ramp', si);
  assert.deepEqual(ramp.phases.slice(0, 2).map(p => [p.label, p.scenarios[0].executor]), [['transition-5', 'ramping-arrival-rate'], ['steady-5', 'constant-arrival-rate']]);
  const registration = ramp.totals.find(x => x.journey === 'event-registration-and-fee-evidence');
  // Hand-derived: transitions 59.4+148.5+346.5+742.5+1485; holds 742.5+1485+3712.5+7425+14850; recovery 49.5 = 31046.4.
  assert.deepEqual(registration.expectedIterations, rational('155232', '5'));
  assert.equal(registration.integerStarts, 31046); assert.deepEqual(registration.remainder, rational(2, 5));
});
test('mfa_single_ip_ceiling', () => {
  const si = identity(); si.allocation['enrolled-mfa-login'] = { accounts: 500, maxVus: 20 }; si.sources = ['127.0.0.1'];
  si.sessionCalendar.forEach(e => { e.source = '127.0.0.1'; }); si.sessionCalendar.length = 30;
  const s = derive('mfa-login', 'baseline', si);
  assert.equal(s.admission.mfaSourceMinimumFullTarget, 750);
  assert.deepEqual(s.admission.mfaSingleSourceCeilingPerSecond, rational(2, 9));
  assert.deepEqual(s.admission.mfaModeledFullTargetPerSecond, rational(500, 3));
  assert.equal(s.admission.mfaSourceMinimumAtPeak, 8); assert.equal(s.admission.feasible, false); assert.equal(s.admission.topologyVerified, false);
  const events = Array.from({ length: 201 }, (_, i) => ({ atMs: i * 10, source: '127.0.0.1', kind: 'mfa', account: `fixture-${i}` }));
  assert.equal(call('validateSessionCalendar', events.slice(0, 200), ['127.0.0.1']).mfaAttempts, 200);
  assert.throws(() => call('validateSessionCalendar', events, ['127.0.0.1']), e => e.code === 'mfa-budget');
  assert.throws(() => call('validateSessionCalendar', [], ['127.0.0.1', '127.0.0.1']), e => e.code === 'sources');
  assert.throws(() => call('validateSessionCalendar', [events[0]], ['127.0.0.2']), e => e.code === 'sources');
});
test('refresh_calendar_obeys_shared_session_ip_budget', () => {
  const events = Array.from({ length: 30 }, (_, i) => ({ atMs: i * 1000, source: '127.0.0.1', kind: i === 29 ? 'logout' : 'refresh', account: `fixture-${i}` }));
  assert.equal(call('validateSessionCalendar', events, ['127.0.0.1']).sessionAttempts, 30);
  assert.throws(() => call('validateSessionCalendar', [...events, { atMs: 30000, source: '127.0.0.1', kind: 'refresh', account: 'fixture-next' }], ['127.0.0.1']), e => e.code === 'session-budget');
  assert.equal(call('validateSessionCalendar', [...events, { atMs: 900000, source: '127.0.0.1', kind: 'refresh', account: 'fixture-next' }], ['127.0.0.1']).sessionAttempts, 31);
  assert.throws(() => call('validateSessionCalendar', [
    { atMs: 1, endMs: 3, source: '127.0.0.1', kind: 'refresh', account: 'fixture-a' },
    { atMs: 2, endMs: 4, source: '127.0.0.1', kind: 'refresh', account: 'fixture-a' },
  ], ['127.0.0.1']), e => e.code === 'session-overlap');
  // Conditional lower bound: only if all 5,000 authenticated mixed identities stay live with one refresh per 900s.
  assert.equal(call('maintenanceSourceMinimum', 5000), 167);
  const refresh = derive('mixed').admission.refresh;
  assert.equal(refresh.condition, 'all-authenticated-identities-live-one-refresh-per-900s');
  assert.equal(refresh.authenticatedIdentitiesFullTarget, 5000); assert.deepEqual(refresh.requestsPerSecond, rational(50, 9));
  assert.equal(refresh.sourceMinimumLowerBound, 167); assert.equal(refresh.feasibleAtFullTarget, false);
});
test('registration_pair_exhaustion', () => {
  const si = identity(); si.allocation['event-registration-and-fee-evidence'].reservedRegistrationPairs = 246;
  assert.throws(() => derive('mixed', 'baseline', si), e => e.code === 'registration-pairs');
  si.allocation['event-registration-and-fee-evidence'].reservedRegistrationPairs = 247; assert.equal(derive('mixed', 'baseline', si).totals[1].integerStarts, 247);
  const pair = { participant: 'fixture-student-a', event: 'fixture-event-a' };
  assert.throws(() => call('validateRegistrationReservations', [pair, pair], 2), e => e.code === 'registration-pairs');
  assert.throws(() => call('validateRegistrationReservations', [pair], 2), e => e.code === 'registration-pairs');
  assert.equal(call('validateRegistrationReservations', [pair, { ...pair, event: 'fixture-event-b' }], 2), 2);
});
test('generator_drop_invalidates_run', () => {
  assert.equal(call('assessOutcome', outcome()).passed, true);
  const dropped = outcome(); dropped.startedIterations = 99; dropped.droppedIterations = 1;
  const result = call('assessOutcome', dropped); assert.equal(result.passed, false); assert.equal(result.droppedIterations, 1);
  const unaccounted = outcome(); unaccounted.startedIterations = 99;
  assert.throws(() => call('assessOutcome', unaccounted), e => e.code === 'arrival-accounting');
  const semantic = outcome(); semantic.semanticFailures = 1; assert.equal(call('assessOutcome', semantic).passed, false);
});
test('unknown_or_external_target_refused', () => {
  for (const origin of ['https://example.com:44300', 'http://127.0.0.1:3000', 'http://127.0.0.1:4000', 'http://localhost:44300', 'http://user:pass@127.0.0.1:44300', 'https://127.0.0.1:44300/api', 'file:///backend/.env']) {
    rejected(r => { r.targets[0].origin = origin; }, 'target');
  }
  rejected(r => { r.targets[0].origin = 'https://127.0.0.1:44302'; }, 'ownership');
  rejected(r => { r.targets.push({ name: 'backend-c', origin: 'https://127.0.0.1:44302' }); }, 'target');
  rejected(r => { r.redirectPolicy = 'follow'; }, 'redirect');
  for (const endpoint of ['tcp://10.0.0.5:2376', 'ssh://builder@example.com', '']) rejected(r => { r.dockerEndpoint = endpoint; }, 'docker-context');
  assert.equal(call('validateRedirect', 'https://127.0.0.1:44300', '/api/events', descriptor()), 'https://127.0.0.1:44300/api/events');
  for (const location of ['https://example.com/private', '//127.0.0.1:4000/api/auth/me', 'https://127.0.0.1:44301/api/auth/me']) {
    assert.throws(() => call('validateRedirect', 'https://127.0.0.1:44300', location, descriptor()), e => e.code === 'redirect');
  }
  assert.throws(() => call('validateTransportRoutes', [{ method: 'GET', route: '/api/grades' }], [{ method: 'GET', path: '/api/events' }]), e => e.code === 'route');
  assert.throws(() => call('validateTransportRoutes', [{ method: 'GET', route: '/api/events' }], []), e => e.code === 'route');
  assert.equal(call('validateTransportRoutes', [{ method: 'GET', route: '/api/events' }], [{ method: 'GET', path: '/api/events/' }]), 1);
  rejected(r => {}, 'route', c => { c.routeInventory = c.routeInventory.filter(route => route.path !== '/api/reconciliation/generate'); });
  rejected(r => { r.profile = 'academic-results'; }, 'profile');
});
test('owner_path_or_missing_proof_refused', () => {
  for (const filename of [path.join(root, 'backend/.env'), path.join(root, 'authorization.txt'), path.join(root, '.cache/scalability/../backend/.env'), fixture.replace('fixture.json', '%2e%2e/.env'), fixture + ':stream', 'fixture.json']) {
    rejected(r => { r.fixture = filename; }, 'path');
  }
  rejected(r => { r.workspace = path.dirname(workspace); }, 'path');
  // No default lookup: without an orchestrator-owned descriptor nothing is inferred.
  assert.throws(() => call('validateRunRequest', request()), e => e.code === 'ownership');
  assert.throws(() => call('validateRunRequest', request(), { repositoryRoot: root }), e => e.code === 'ownership');
  rejected(r => { r.ownedDescriptor = descriptor(); }, 'fields');
  rejected(r => { r.sourceSha256 = 'c'.repeat(64); }, 'ownership');
  rejected(r => { r.sourceIdentity.modelSha256 = 'd'.repeat(64); }, 'model-identity');
  rejected(r => {}, 'ownership', c => { delete c.ownedDescriptor.buildSha256; });
  rejected(r => {}, 'missing-proof', c => { c.ownedDescriptor.proofs = c.ownedDescriptor.proofs.filter(p => p.kind !== 'backend-build'); });
  // A prior generation's proof (e.g. an earlier suite/shared-app/image result) cannot be stitched into this one.
  rejected(r => {}, 'artifact-generation', c => { c.ownedDescriptor.proofs[2].generationId = 'd'.repeat(32); });
  rejected(r => { r.artifactGenerationId = 'd'.repeat(32); }, 'artifact-generation');
  for (const key of ['DATABASE_URL', 'DOCKER_HOST', 'DOCKER_CONTEXT', 'NODE_OPTIONS', 'path']) rejected(r => { r.childEnvironmentKeys.push(key); }, 'environment');
  rejected(r => { r.childEnvironmentKeys = ['PATH', 'PATH']; }, 'environment');
});
test('unbudgeted_service_refused', () => {
  const r = call('validateRunRequest', request(), context());
  assert.deepEqual(r.envelope, { parentCpuMilli: 2000, parentMemoryBytes: 4000000000, cpuMilli: 2000, memoryBytes: 3690987520, memoryHeadroomBytes: 309012480 });
  rejected(r => { r.resources.parentCpuMilli = 2001; }, 'resources');
  rejected(r => { r.resources.parentMemoryBytes = 4294967296; }, 'resources');
  rejected(r => { r.resources.services[0].cpuMilli += 1; }, 'resources');
  rejected(r => { r.resources.services[0].memoryBytes += 4000000000; }, 'resources');
  rejected(r => { r.resources.services.push({ ...r.resources.services[0], name: 'hidden-scanner' }); }, 'resources');
  rejected(r => { r.resources.services.pop(); }, 'resources');
  rejected(r => { r.resources.services[6].name = 'monitor-sidecar'; }, 'resources');
  rejected(r => { r.resources.services[0].extraSwapBytes = 1; }, 'resources');
  rejected(r => { r.resources.services[0].image = 'example/backend:latest'; }, 'resources');
  rejected(r => { r.resources.services[0].image = `sha256:${'e'.repeat(64)}`; }, 'ownership');
});
test('secret_fields_redacted', () => {
  const publicValue = call('publicSummary', { status: 'structure-validated', checks: 12, action: 'contracts', password: 'never-export-this', cookies: 'secret-cookie', nested: { token: 'secret-token' }, path: path.join(root, 'backend/.env'), capacityValidated: true, executionAllowed: true });
  const text = JSON.stringify(publicValue);
  assert(!/never-export-this|secret-cookie|secret-token|\.env/.test(text));
  assert.deepEqual(Object.keys(publicValue).sort(), ['action', 'capacityValidated', 'checks', 'executionAllowed', 'status']);
  assert.equal(publicValue.capacityValidated, false); assert.equal(publicValue.executionAllowed, false);
  assert.equal(call('publicSummary', { status: 'passed', code: 'Bearer abc.def' }).code, undefined);
  let reads = 0; const r = request(); Object.defineProperty(r, 'password', { enumerable: true, get() { reads++; throw Error('secret'); } });
  assert.throws(() => call('validateRunRequest', r, context()), e => e.code === 'fields'); assert.equal(reads, 0);
  const nested = request(); Object.defineProperty(nested.sourceIdentity, 'modelSha256', { enumerable: true, get() { reads++; throw Error('secret'); } });
  assert.throws(() => call('validateRunRequest', nested, context()), e => e.code === 'fields'); assert.equal(reads, 0);
  rejected(r => { r.runtime.password = 'never-export-this'; }, 'fields');
  const accepted = JSON.stringify(call('validateRunRequest', request(), context()));
  assert(!accepted.includes(root.replace(/[\\/]+$/, '')) && !accepted.includes('fixture-account-'));
});

// Retained draft contracts.
test('noninteger_600s_rates_are_converted_exactly_not_rounded', () => {
  const registration = derive('mixed', 'baseline', identity(), 50001).phases[0].scenarios[1];
  assert.equal(registration.rate, 4950099); assert.equal(registration.timeUnitSeconds, 30000000);
  assert.deepEqual(registration.rationalRatePer600s, rational(4950099, 50000));
});
test('fixture_accounts_cannot_be_fractional_or_below_required', () => {
  const si = identity(); si.allocation['event-finance-dashboard'].accounts = 0.5;
  assert.throws(() => derive('mixed', 'baseline', si), e => e.code === 'allocation');
  si.allocation['event-finance-dashboard'].accounts = 0; assert.throws(() => derive('mixed', 'baseline', si), e => e.code === 'allocation');
  si.allocation['event-finance-dashboard'] = { accounts: 1, maxVus: Infinity }; assert.throws(() => derive('mixed', 'baseline', si), e => e.code === 'allocation');
});
test('smoke_is_one_serial_journey_then_read_only_60s_at_one_per_second', () => {
  const pub = derive('public', 'smoke');
  assert.deepEqual(pub.phases.map(p => [p.label, p.seconds]), [['one-iteration-smoke', null], ['read-only-smoke', 60]]);
  assert.deepEqual(pub.phases[0].scenarios[0], { journey: 'public-publication', executor: 'per-vu-iterations', requestsPerIteration: 3, activeEquivalents: null,
    allocatedFixtureAccounts: 0, maxVus: 1, vus: 1, iterations: 1, timeUnitSeconds: null, rate: null, rationalRatePer600s: null, expectedIterations: rational(1), integerStarts: 1, observedUsers: null });
  assert.deepEqual(pub.phases[0].apiRps, null);
  const readOnly = pub.phases[1].scenarios[0];
  assert.equal(readOnly.executor, 'constant-arrival-rate'); assert.equal(readOnly.rate, 600); assert.equal(readOnly.timeUnitSeconds, 600);
  assert.deepEqual(readOnly.expectedIterations, rational(60)); assert.deepEqual(pub.phases[1].apiRps, rational(3)); assert.equal(pub.totals[0].integerStarts, 61);
  // Mutation smoke stays serial: one iteration per scenario, no 60s rate phase.
  const mixed = derive('mixed', 'smoke');
  assert.deepEqual(mixed.phases.map(p => p.label), ['one-iteration-smoke']);
  assert(mixed.phases[0].scenarios.every(x => x.iterations === 1 && x.vus === 1 && x.rate === null));
});
test('soak_and_breakpoint_require_measured_prerequisite', () => {
  assert.throws(() => derive('public', 'soak'), e => e.code === 'measured-prerequisite');
  const si = identity(); si.passingBaselineSha256 = hash; si.highestPassingFraction = rational(1);
  // +10 points per 2m+15m step, absolute ceiling 200%: a passing 100% steady stage reaches 200% in ten steps.
  const full = derive('public', 'breakpoint', si);
  assert.deepEqual(full.phases.at(-1).toFraction, rational(2)); assert.equal(full.phases.length, 20);
  si.highestPassingFraction = rational(1, 2); // 4h total bound: fourteen 1020s steps reach only 190%.
  const capped = derive('public', 'breakpoint', si);
  assert.deepEqual(capped.phases.at(-1).toFraction, rational(19, 10)); assert.equal(capped.phases.reduce((n, p) => n + p.seconds, 0), 14280);
  si.highestPassingFraction = rational(101, 100); assert.throws(() => derive('public', 'breakpoint', si), e => e.code === 'measured-prerequisite');
});
test('valid_structure_is_not_live_ownership_or_execution_authority', () => {
  const r = call('validateRunRequest', request(), context());
  assert.equal(r.status, 'structure-validated'); assert.equal(r.executionAllowed, false); assert.equal(r.liveOwnershipVerified, false);
  assert.equal(r.evidenceClass, 'capacity-candidate'); assert.equal(r.capacityValidated, false);
  for (const check of ['physical-path-and-workspace-bytes', 'no-symlink-or-junction-escape', 'target-process-and-exclusive-lease', 'local-docker-context-and-clean-environment', 'redirect-destination-and-origin']) assert(r.requiredLiveChecks.includes(check));
});
test('capacity_mode_refuses_functional_or_relaxed_runtime', () => {
  for (const [field, value] of [['nodeEnv', 'test'], ['quotaStore', 'memory'], ['bcryptRounds', 4], ['bcryptRounds', 11], ['scannerEnforced', false], ['noCookiesReset', false], ['accessTtlSeconds', 3600], ['sessionIpLimit', 300], ['mfaIpLimit', 2000], ['reportsPerAccount', 50], ['trustProxyHops', 1], ['cookiesSecure', false]]) {
    rejected(r => { r.runtime[field] = value; }, 'runtime');
  }
  rejected(r => { r.runtime.hashRounds = [{ rounds: 4, accounts: 51 }]; }, 'runtime');
  rejected(r => { r.runtime.hashRounds = [{ rounds: 12, accounts: 50 }, { rounds: 11, accounts: 1 }]; }, 'runtime');
  rejected(r => { r.runtime.hashRounds = [{ rounds: 12, accounts: 50 }]; }, 'runtime');
  // A functional NODE_ENV=test/cost-4 run is labeled functional-only and cannot be relabeled into capacity.
  const functional = request(); functional.mode = 'functional'; functional.runtime = { ...capacityRuntime(), nodeEnv: 'test', quotaStore: 'memory', bcryptRounds: 4, hashRounds: [{ rounds: 4, accounts: 51 }], scannerEnforced: false };
  const result = call('validateRunRequest', functional, context());
  assert.equal(result.evidenceClass, 'functional-only'); assert.equal(result.capacityValidated, false);
  functional.mode = 'capacity'; assert.throws(() => call('validateRunRequest', functional, context()), e => e.code === 'runtime');
  rejected(r => { r.mode = 'diagnostic'; }, 'request');
});
test('capacity_cookies_require_https_and_declared_expiry_coverage', () => {
  rejected(r => { r.targets[0].origin = 'http://127.0.0.1:44300'; }, 'runtime', c => { c.ownedDescriptor.targets[0].origin = 'http://127.0.0.1:44300'; });
  rejected(r => { r.sourceIdentity.sessionCalendar = []; }, 'session-coverage');
  rejected(r => { r.sourceIdentity.issuedSessions = []; }, 'session-coverage');
  rejected(r => { r.sourceIdentity.sessionCalendar[0].atMs = 900000; r.sourceIdentity.sessionCalendar[0].endMs = 900100; r.sourceIdentity.sessionCalendar.sort((a, b) => a.atMs - b.atMs); }, 'session-coverage');
  rejected(r => { r.sourceIdentity.issuedSessions[0].accessExpiresAtMs = 3600000; }, 'session-coverage');
});
test('shed_429_503_count_in_error_denominator', () => {
  const observation = outcome(); observation.successfulRequests = 991; observation.failures.http429 = 4; observation.failures.http503 = 5;
  const below = call('assessOutcome', observation); assert.equal(below.passed, true); assert.equal(below.errors, 9);
  observation.successfulRequests = 990; observation.failures.http503 = 6;
  const shed = call('assessOutcome', observation); assert.equal(shed.passed, false); assert.equal(shed.errors, 10);
  observation.successfulRequests = 1000; assert.throws(() => call('assessOutcome', observation), e => e.code === 'outcome-accounting');
});
test('runner_actions_validate_shape_only', () => {
  assert.deepEqual(call('validateRunnerCommand', ['contracts']), { action: 'contracts', executionAllowed: false });
  for (const [action, flag] of [['prepare', '--request-file'], ['run', '--manifest'], ['summarize', '--manifest'], ['cleanup', '--manifest']]) {
    const result = call('validateRunnerCommand', [action, flag, path.join(tmpdir(), 'phase2-unread', 'never-created.json')]);
    assert.deepEqual(result, { action, executionAllowed: false, available: false });
  }
  for (const argv of [[], ['prepare'], ['prepare', '--manifest', path.join(root, 'x.json')], ['run', '--request-file', path.join(root, 'x.json')], ['run', '--manifest', 'relative.json'],
    ['cleanup', '--manifest', `${root}x\u0000.json`], ['contracts', '--unexpected'], ['probe', '--manifest', path.join(root, 'x.json')], ['run', '--manifest', path.join(root, 'x.json'), '--force']]) {
    assert.throws(() => call('validateRunnerCommand', argv), e => e.code === 'usage');
  }
});
test('runner_cli_refuses_unavailable_actions_without_touching_paths', () => {
  const runner = fileURLToPath(new URL('./phase-2-runner.mjs', import.meta.url)), scripts = path.dirname(runner);
  assert(existsSync(runner), 'Task 1 runner missing');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => ['PATH', 'SYSTEMROOT', 'WINDIR'].includes(key.toUpperCase())));
  // The Node permission model grants reads only to the scripts directory, so any open/stat of the given path would fail the child.
  const guard = ['--permission', `--allow-fs-read=${scripts}`];
  for (const argv of [['prepare', '--request-file', path.join(root, 'backend/.env')], ['run', '--manifest', path.join(root, 'authorization.txt')], ['summarize', '--manifest', fixture], ['cleanup', '--manifest', path.join(tmpdir(), 'phase2-unread', 'manifest.json')]]) {
    const child = spawnSync(process.execPath, [...guard, runner, ...argv], { cwd: scripts, env, encoding: 'utf8', timeout: 10000, windowsHide: true });
    assert.equal(child.status, 2, `CLI child status ${child.status}; spawn code ${child.error?.code ?? 'none'}`); assert.equal(child.stderr, '');
    const result = JSON.parse(child.stdout);
    assert.deepEqual(result, { status: 'refused', capacityValidated: false, executionAllowed: false, action: argv[0], code: 'not-available' });
    assert(!/\.env|authorization|fixture|manifest|[\\/]/.test(child.stdout));
  }
  const usage = spawnSync(process.execPath, [...guard, runner, 'probe', '--manifest', path.join(root, 'backend/.env')], { cwd: scripts, env, encoding: 'utf8', timeout: 10000, windowsHide: true });
  assert.equal(usage.status, 1); assert.deepEqual(JSON.parse(usage.stdout), { status: 'failed', capacityValidated: false, executionAllowed: false, code: 'usage' });
});
console.log(JSON.stringify({ status: failures ? 'failed' : 'passed', checks, failures, capacityValidated: false, executionAllowed: false }));
process.exitCode = failures ? 1 : 0;
