# Shared quota response lifecycle review

Date: 2026-10-17. Status: isolated prototype, typed utility and expanded lifecycle/delegate/readiness units pass. Application source wiring now exists; full application and real shared-store integration acceptance remain open. This supplements [shared-quota-design.md](shared-quota-design.md). No owner runtime/environment/data/MFA change or commit was made by this lifecycle review.

## Reproduction and result

The installed express-rate-limit 8.7.1 limiter returns its main middleware promise, but launches its successful-response refund from a detached `finishPromise.then` chain. Tracking the returned middleware promise alone allows graceful shutdown to disconnect a dependency while the refund remains pending.

Ignored fixture `.cache/scalability/quota-lifecycle-20261017/verify-lifecycle.ts` imports actual Express 5.3.0, installed express-rate-limit 8.7.1 and the public `backend/src/utils/request-work.ts` implementation. A fake Store controls increment/refund barriers only. Every case uses actual `skipSuccessfulRequests: true`, the default success predicate and the default IP key generator; the fake store HMACs the resulting trusted key inside its increment/decrement methods. The fixture contains no app/env/Prisma import; its module-cache assertion checks that those modules and dotenv were not loaded.

Actual command `node .cache/scalability/quota-lifecycle-20261017/run.cjs` passes **88 checks across 10 cases**, on Node v24.13.1. The private `results.json` records aggregate outcomes. The negative control releases its invocation lease, starts the refund with active work zero, and disconnects while the refund is unsettled. The fixed wrapper starts its refund with active work one and disconnects only after refund settlement, with zero remaining work. Both responses remain 204.

| Case | Actual result |
| --- | --- |
| Invocation-only negative control | Disconnect observes an unsettled refund, reproducing the bug |
| Fixed held refund | Drain waits; refund settles before disconnect |
| Response finishes while increment remains held | Lease stays active while increment is held; later attached refund remains tracked |
| Client abort while increment remains held | Lease remains until increment settles; no refund/controller action |
| Increment error | HTTP 503, no refund, one lease release |
| Quota exhausted | HTTP 429, no refund, one lease release |
| Failed login | HTTP 401, no refund, one lease release |
| Expired reset time | HTTP 204; installed middleware skips refund; lease releases |
| Refund rejection | Error supervised, failure flagged, no detached unhandled rejection |
| Held refund reaches shutdown deadline | Failed/deadline with one unfinished work item; no dependency disconnect before or after later settlement |

Strict standalone fixture checking also passes with `node node_modules/typescript/bin/tsc --noEmit --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --esModuleInterop --module CommonJS --moduleResolution Node --target ES2022 --types node --skipLibCheck .cache/scalability/quota-lifecycle-20261017/verify-lifecycle.ts`.

The initial tsx invocation failed before fixture execution with esbuild `spawn EPERM`. The replacement ignored runner uses installed TypeScript in process and permits exactly two TypeScript files: this fixture and the public RequestWork utility. It changes no generated dependency or product file. The successful runs use that replacement runner.

## Typed source port

`backend/src/utils/quota-request-work.ts:29` now exports `withQuotaRequestWork(limiter: RequestHandler): RequestHandler`. It implements the proven pre-reserved lease and response/promise/immediate ordering below. It exports the request ALS and `getQuotaRequestContext`/`requireQuotaRequestContext` accessors. The required accessor throws synchronously without a context. Each context exposes a generation `leases` map of `{ key, token, refunded }`, plus `beginRefund()` returning an idempotent settlement callback. Beginning refund work after the wrapper releases throws synchronously, and settled generation metadata is cleared.

`backend/scripts/verify-scalability-quota-lifecycle.ts` now runs the same ten actual Express/ERL scenarios against that actual source utility. Its invocation-only negative control remains in the fixture. The original **88 timing/version/module-boundary assertions** pass unchanged in purpose, plus **25 context assertions** covering missing/closed context refusal, cleared generation metadata and duplicate refund settlement. The negative control still observes one unsettled refund at dependency disconnect; the fixed held-refund case observes zero. No existing test file or assertion was changed.

Actual port verification commands all pass:

- `node .cache/scalability/quota-lifecycle-20261017/run-product.cjs`: the initial port passes 88 timing checks and 25 context checks. The expanded run below also passes 55 infrastructure checks; aggregate report in ignored `product-results.json`. The runner allowlists only the fixture and its explicit env-free quota/request-work/resource-admission dependencies. The fixture asserts that app/env/ORM/dotenv modules are absent from its runtime module cache.
- `node node_modules/typescript/bin/tsc -p backend/scripts/tsconfig.verification.json`: exit 0, using existing strict verifier settings.
- `node node_modules/typescript/bin/tsc -p backend/tsconfig.json`: exit 0, using the existing product build settings.

The adapter must obtain its context and call `beginRefund()` synchronously before starting refund I/O, catch/supervise its own failures, and invoke settlement in finally. It must reject missing context before dispatching a command. No request-work lease may be acquired from the finish/refund callback. The root integration now uses this utility around each limiter; the unit results do not establish a running full application or real store acceptance.

## Hostile integration review and actual shutdown callback

Independent source review found two integration races/behavior changes, both corrected in root-owned files before integration acceptance:

1. A cleanup callback that awaits quota close before starting database disconnect can start that second action after the shutdown deadline. The public helper only checks its settled flag before invoking the callback. `server.ts` now starts both cleanup promises together with `Promise.all` after accepted work is idle. A deterministic held-cleanup fixture verifies both cleanup actions start before the deadline, the failed result remains final, and settling the held action later causes no new database action or force callback.
2. Checking runtime readiness in `delegateQuota` before invoking the real limiter blocked requests that its existing mutation skip deliberately excludes. The delegate now requires its response binding and invokes the real limiter, which evaluates skip before reaching the store's readiness guard. Readiness remains 503 when the dependency is unavailable. Root also guards closed memory-store increments.

The expanded tracked fixture now passes **168 checks: 88 original timing/version/module assertions, 25 context assertions and 55 infrastructure assertions**. The held-refund deadline now uses the actual `createGracefulShutdown.forceCleanup` callback to release its fake dependency, replacing the earlier caller-hook model. It verifies one callback on failure, no callback on successful drain, no premature dependency disconnect and no late disconnect after refund settlement. Additional actual helper cases cover maintenance cleanup failure, dependency cleanup rejection, a throwing force callback, and a deadline after cleanup has already started; none turns the failed result into success or runs forced cleanup twice.

Actual `readinessHandler` HTTP cases verify unavailable/ready/draining JSON, status 503/200/503, `Cache-Control: private, no-store`, bounded `Retry-After: 5` on denial, absence of stale retry after recovery, and preservation of the legacy no-dependency default. Draining short-circuits dependency checks.

Actual production `createSensitiveActionLimits`, response binding, delegate and quota error handler run in an env/ORM-free loopback fixture with a fixed synthetic actor and an unavailable fake store. GET/HEAD/OPTIONS and auth/recovery PATCH retain their existing skip without invoking increment; a consuming PATCH reaches increment and returns typed 503/no-store/retry. A missing binding returns 503. Creating a second app does not replace the first app's runtime. The synthetic actor is unit setup, not evidence of real authentication or event authorization.

Read review confirms all four auth limiters keep their default IP generators unset, the mutation skip and authenticated account keys remain intact, the response WeakMap isolates app runtimes, all eight policies register before startup, and server startup awaits shared protection before listen. Recovery has bounded delayed attempts outside request handling, tracked by RequestWork; stopping maintenance cancels future scheduling. The inspected dependency graph introduces no factory/delegate cycle. These source observations do not substitute for the separate real Valkey/application/security acceptance runs.

## Ordering contract for the product port

Reserve a RequestWork lease before invoking the login limiter and establish request-local ALS around its invocation. Attach response finish/close listeners before ERL. Keep the lease until the limiter promise settles, a terminal response event is observed, a subsequent `setImmediate` boundary passes, and the refund-pending count is zero. Refund pending must increment synchronously before decrement's first await; always settle it in finally, supervise failures and fail the adapter without rejecting the detached ERL chain. Release once and remove wrapper listeners.

Installed `node_modules/express-rate-limit/dist/index.cjs:915` creates the finish promise before increment; `:1041` attaches its refund reaction after increment. That reaction awaits the synchronous default `statusCode < 400` predicate (`:831`), then calls decrement (`:1047`). These promise continuations run before the subsequent immediate boundary. Scheduling that boundary only when finish fires is insufficient: finish may occur while increment is held. Schedule it after both terminal observation and limiter settlement. Expired reset-time refunds are skipped at `:1009`, so a release path that waits unconditionally for decrement would leak.

This proof depends on the installed default synchronous success predicate and pinned middleware behavior. A future asynchronous predicate or dependency change requires source review and a new ordering proof. Do not substitute a custom predicate, disable refunds or change assertions to preserve the current result.

## Integration requirements still open

- Preserve all four auth IP generators unset in `backend/src/config/rate-limit.ts:7,16,29,40`. Installed default IP/proxy/X-Forwarded-For/Forwarded validations at `index.cjs:834-837` and IPv6 /56 normalization at `:839-845` must remain active. Apply HMAC inside the store after normalization, including decrement. Authenticated upload/action/document/report stores receive the existing verified account identity.
- Construct eight policy/middleware instances per app. Existing route exports can delegate through a response-bound WeakMap runtime; do not replace the current process singleton with another global adapter. Register and initialize all eight policies before awaiting adapter startup and before listening. Store init errors are logged/caught by ERL, so runtime startup must independently reject missing/invalid initialization.
- Extend readiness to include adapter readiness and install typed quota 503 handling before the generic error handler. Shared failure has no local-memory fallback. Isolated fixtures select memory explicitly.
- Stop admission, settle accepted quota/refund work, then close the owned quota client and database. The public RequestWork force-cleanup hook is now exercised by actual failure/deadline cases. Root wires it to synchronous adapter destruction; actual Valkey client destruction during application shutdown still belongs to real integration acceptance.
- Port guarded scripts, generation-token refunds, registry/cardinality controls and their real stored-state tests together. This fake Store proves event/promise/drain ordering only; it implements no Valkey atomicity, generation fencing, multi-replica quotas, persistence, timeout transport, TLS or capacity guarantee. Repeat the lifecycle cases with the owned real Valkey adapter, then inherited security/API/browser checks in the proven isolated verification workspace.
