# Shared quota wiring review

Reviewed 2026-10-18 on `perf/world-class-scalability`, against uncommitted application integration. This is a component and source review; complete application/browser acceptance and Phase 1 remain open. No owner dotenv, MFA material, original-workspace ORM, or database was imported or accessed.

## Verified findings and fixes

| Severity | Finding and reproduction | Resolution |
| --- | --- | --- |
| Medium / P2 | A valid `maxInFlight=1` could never start or recover. Maintained `RedisStore.init` starts increment/get script loads concurrently, so its second load immediately hits the adapter's one-command bound. A synthetic adapter-only probe reproduced cap 1 failing with `QuotaUnavailable/backpressure` while cap 2 started. | `backend/src/security/quota-adapter.ts:83` sequences get-script loading after increment-script loading. The same probe now starts at both caps. Actual verification covers all eight policies at cap 1, blackholed commands, exactly one uncertain write, fresh recovery and successful-login refund. Admission limits and deadlines are unchanged. |
| Medium / P2 | The shared policy manifest omitted Express trusted proxy hops. Two actual fixture applications with identical default IP generator functions and the same namespace, but proxy hops 0/1, both started. The same forwarded user received six accepted requests for a budget of three, then two 429 responses. The maintained unexpected-forwarding validator logged the disagreement but continued. | `backend/src/security/quota-adapter.ts:139` validates `trustedProxyHops` as an integer 0 through 10 (default 0); line 304 binds it into the HMAC policy manifest. Environment selection forwards `env.TRUST_PROXY_HOPS`. The actual verifier sets Express to the configured value: different hops now deny startup; two hop-1 replicas jointly admit exactly three of eight attempts and deny five. |

The review found no further concrete defect in application bindings, existing authenticated identity checks, route skips, quota error mapping, request/refund leases, recovery scheduling or shutdown ownership. This is not proof that undiscovered defects are absent. Proxy configuration binding does not prove correct ingress topology or protection against direct access around a trusted proxy.

## Actual evidence

Final private artifact: `.cache/scalability/quota-typed-results-93570228378a964f.json`, completed `2026-10-17T23:34:46.482Z`. The guarded verifier used only the approved owner-only fake Valkey profile and its exact pressure container, with both `--pressure --restart-owned-pressure`; no PostgreSQL operation occurred. Final strict verifier TypeScript exits 0.

The run passes 767 checks. Counts include individual synthetic fill writes and actual OOM replies, so they vary with live memory pressure; this run has 588 successful fill writes and four actual OOM replies. It preserves the earlier cross-process, corruption, generation-refund, partial-reservation, backpressure, pressure and restart controls while adding proxy-consistency and one-command cases:

- Two independent processes jointly accept 128 of 256 new identity/policy pairs; the remaining 128 receive 503. All eight policies retain known exhausted identities at full cardinality.
- Twelve corrupt-state cases deny. The upstream refund negative control admits four failures for budget three; the generation-aware adapter retains exactly three.
- Both cap 1 and cap 4 deny all 32 stalled requests, admit exactly one/four uncertain writes and recover without replay. Observed elapsed times are 303.967/303.904 ms against the unchanged 250 ms command deadline; successful login refunds settle within the configured command bound.
- Actual noeviction pressure retains exhausted quotas, reports zero evictions and denies without fallback. Used memory is 1,093,160 / 4,192,128 / 1,118,416 bytes before pressure / at OOM / after own-key cleanup; AOF grows 29,902,814 / 32,400,528 / 32,460,520 bytes. Memory cleanup does not bound disk history.
- Normal restart changes the run ID and retains the actual counter value three plus registry slot one. Pre/post PTTL is 4,623/2,515 ms across 2,109.452 ms of observed restart work. The unchanged five-second policy denies at server uptime one second and starts at five seconds.

| Final source | SHA256 |
| --- | --- |
| `backend/src/security/quota-adapter.ts` | `bb94d282f59af0b5eef3fdf379089bee79159c08aac220d0780417e93dd4e206` |
| `backend/scripts/verify-scalability-quotas.ts` | `366831864adc9e0eab93f20fb5742cee45e612414e81f38b674e2a78b8e87998` |

Failed evidence is retained: `quota-typed-failed-1792279749381.json` stopped at the guard because the approved pressure fixture was not running; `quota-typed-failed-1792279887511.json` reached 881 checks but failed the original normal-restart retention assertion without timing diagnostics; `quota-typed-failed-1792279998435.json` records the actual six-for-three proxy mismatch. An instrumented intermediate full run (`quota-typed-results-cc6f1ef9d8fff794.json`) passed 869 checks before the proxy binding fix. The cause of the uninstrumented 881-check retention failure remains unverified. Its assertions/windows were preserved; subsequent successful runs do not erase or diagnose it.

## Remaining acceptance gates

Complete application startup/recovery scheduling, authenticated two-instance APIs, inherited application/security suites and affected browser flows remain separate gates. Final image/dependency/secret checks, ingress topology, persistence crash/fsync/disk-full behavior, AOF retention, resource capacity and the production-window v2 restart drill remain open. These local observations establish no throughput or VPS capacity.

The manifest change intentionally denies an existing namespace with an older fingerprint. A coordinated deployment/namespace transition must preserve outstanding budgets; no automatic namespace rotation, reset, memory fallback or mixed-fleet rollout is introduced.
