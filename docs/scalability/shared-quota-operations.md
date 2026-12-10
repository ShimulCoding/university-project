# Shared request protection: local integration notes

Status: application integration is under verification. This document does not authorize a deployment or a change to the owner's running configuration. The component tests use synthetic identities and the explicitly approved local services only.

## Policy compatibility

All windows remain fifteen minutes. Authentication uses the installed middleware's default socket/proxy IP validation and IPv6 /56 grouping. Account policies use the authenticated account ID after backend authentication and the existing route preflight.

| Policy | Allowance | Identity / existing exception |
| --- | ---: | --- |
| Authentication | 10 | IP |
| Password sign-in | 10 failures | IP; successful responses refund their own counter generation |
| Session | 30 | IP |
| MFA | 200 | IP; database ticket/identity budgets remain separate |
| Upload | 30 | Authenticated account; existing authorization/preflight retained |
| Mutations | 240 | Authenticated account; GET/HEAD/OPTIONS and `/api/auth` retain their existing skip |
| Protected documents | 120 | Authenticated account |
| Report generation | 5 | Authenticated account; existing single-process concurrent-work admission remains |

These are abuse limits, not measured throughput. The registry cap applies to live identity/policy pairs, including refunded zero-count sign-in generations until expiry. It must be chosen from measured active workloads and service memory/disk headroom. There is no production default for it.

## Configuration contract

`QUOTA_STORE=memory` is available only for single-instance development/test. Shared settings must all be absent in that mode. Production requires `QUOTA_STORE=valkey`; an incomplete configuration stops startup. No store error switches to memory.

Required shared settings are `QUOTA_HOST`, `QUOTA_PORT`, `QUOTA_USERNAME`, `QUOTA_PASSWORD`, `QUOTA_NAMESPACE`, `QUOTA_HMAC_KEY` and `QUOTA_MAX_COUNTER_KEYS`. The host is restricted to `127.0.0.1` or the private Compose service `quota`. The current adapter requires Valkey 9.1.2. It is not a cross-host encrypted transport adapter; do not expose its plaintext connection beyond the private local network. Cross-host verified TLS is a separate gate.

Use an independent random store password (32–1024 characters) and an independent random 32-byte HMAC key encoded as 64 lowercase hex characters. Never copy JWT, MFA or store credentials into the HMAC setting. The parser rejects the checked key-reuse cases. Keep values in private ignored configuration, never a command argument, report or Git file. The public environment example documents names only.

Optional bounds are command deadline 250–1000 ms (default 1000), connection deadline 250–5000 ms (default 2000), and outstanding commands 1–256 (default 64). They are bounds per process, not a fleet capacity claim. A timeout destroys the owned connection; an unknown write is never replayed.

## Startup, recovery and shutdown

All eight policies register before startup. A permanent HMAC configuration fingerprint binds the cap, policy limits/windows, refund behavior, trusted proxy hop count and actual middleware identity/skip functions. All instances sharing a namespace must use the same configuration and compiled artifact. A mismatched instance fails closed. A namespace/key/policy transition needs a separately reviewed handoff that preserves existing limits; changing the namespace to escape an exhausted or damaged budget is unsafe. Configure the ingress chain consistently; an instance that interprets the same client as a different IP otherwise multiplies that client's allowance. The typed runtime forwards the same parsed hop count used by Express.

A new connection refuses admission until the store's observed uptime reaches the longest window: fifteen minutes for the application. This conservative restart hold prevents loss of persisted recent counters from silently reopening budgets. Recovery attempts establish a new bounded connection outside requests, with one attempt at a time and capped exponential backoff plus jitter. They do not replay request commands. `/health` remains liveness; `/readyz` also requires the quota dependency and returns `503` with `Retry-After` when unavailable. Existing read/auth-route skips remain intact.

Requests that require an unavailable store return `503`, `Cache-Control: private, no-store` and `Retry-After: 1`. Exhausted budgets remain `429`. At the aggregate cap, new identity/policy pairs receive `503` while existing counters continue to enforce their budgets. Corrupt state fails closed; repair is an operator task, never automatic counter deletion.

Shutdown stops recovery and new admission, waits for accepted request/refund work, then closes quota and database connections. The shutdown deadline force-destroys the quota connection and retains a failed exit. Successful-login refunds reserve work before the detached middleware callback can race draining.

## Reproducible checks

From the repository root, the following component commands do not import the original application or ORM:

```powershell
npm run verify:scalability-quota-lifecycle --workspace backend
npm run verify:scalability-quota-logging --workspace backend
npm run verify:scalability-quota-recovery --workspace backend
```

After a backend build, `npm run verify:scalability-quota-runtime --workspace backend` checks the actual compiled factory/delegates with real memory stores and owned loopback HTTP requests in bounded clean-environment children. It denies ORM/operational-app imports before code, checks the exact default policy budgets/windows, and separately tests production memory rejection without a store connection. Synthetic identity headers exist only inside that fixture. This is a factory integration check; it does not authenticate users or exercise the complete application.

After a backend build, `npm run verify:scalability-quota-configuration --workspace backend` starts bounded, clean-environment children from an empty private test directory. It verifies the real built parser with synthetic settings, outside-dotenv tripwires and zero network connections.

The real-store component verifier additionally requires `--profile` pointing to an explicit owner-only approved fake profile. Its path and service/container/image/ACL checks must pass before it connects. `--pressure --restart-owned-pressure` are separate opt-ins restricted to the exact pressure fixture; omit them for routine component checks. Never supply the owner's application environment as a fixture. Full application verification must run inside the proven public-source/materialized-dependency workspace because the legacy generated Prisma client otherwise attempts owner-dotenv loading.

## Open acceptance gates and rollback

The component's real-store/refund/corruption/OOM/restart tests, configuration parser, safe logger and controlled lifecycle tests are separate evidence. Whole-application two-instance authorization, recovery/drain, inherited security suites, browser flows, final images and release scans remain required before integration acceptance. Read `PLAN.md`, `LOG.md` and `HANDOFF.md` for actual results; commands listed here do not imply they were all executed.

Persisted counter memory and disk are independent budgets. Maxmemory/noeviction and the registry cap do not bound AOF history, rewrite buffers or filesystem growth. The isolated pressure tests measured that cleanup increases AOF history. Disk-full/fsync/crash/failover/split-brain, alerting and restore drills remain open. There is no accepted public deployment configuration yet.

Rollback for the authorized local work stops only owned fake processes/services and restores the prior single-instance test artifact/configuration, preserving test evidence and persisted state. An active shared fleet must continue denying protected requests during a store outage; local-memory fallback would restore the reproduced multiplied allowance. The owner's database, MFA and runtime configuration are outside this rollback scope.
