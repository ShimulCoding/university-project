# Shared quota application runtime review

Reviewed 2026-10-27 on `perf/world-class-scalability`. The complete authenticated two-process shared-quota application run passes. This concern owns only `backend/scripts/verify-scalability-shared-app.ts` and this evidence note. The verified materialized graph predates the separate dependency updates; release acceptance remains open.

## Boundary and unchanged policies

The reviewed verifier SHA256 is `16d7803795fe7d688e90961ef38aeb3b46297dd22e33c8b053df5070672cedee`. It refuses the original repository before application/environment/Prisma imports, then requires an exact proven materialized workspace. Its real application workers use separate processes, loopback ephemeral ports, matching verifier hashes and zero boundary violations. They authenticate isolated student accounts and an event Finance Controller through actual password and one-use MFA recovery-code endpoints. No owner account, factor, private configuration or existing application database is a fixture.

The verifier exercises the existing eight fifteen-minute policies: authentication 10, failed login 10, session 30, MFA 200, upload 30, mutation 240, documents 120 and reports 5. It alternates requests across two processes and tests fabricated identity/forwarding headers, successful-login refunds, student evidence ownership, current event membership, cross-event denial, document audit counts, persisted report counts and orderly drain. These establish no capacity claim.

Actual original-root refusal passes with exit 1 at `workspace-boundary`, before any verifier assertion. Dotenv/ORM/application/TCP tripwires each observe zero attempts. Evidence: ignored `.cache/scalability/shared-app-root-refusal-ee289615d6d54496972478faf0d0360a/report.json`; launcher `.cache/scalability/shared-app-root-refusal-20261027.mjs`. The initial sandbox attempt could not spawn the Windows ACL helper (`EPERM`). An intermediate probe counted tsx's local named-pipe IPC as network activity; the corrected probe distinguishes that local IPC while retaining TCP denial. Neither attempt accessed a database or store.

Strict `npm run verify:types --workspace backend` passes. Static route review confirms that the revoked finance document request consumes one document allowance without an access audit, leaving 119 allowed reads/audits; malformed upload data reaches schema rejection after current ownership preflight. Static checks are not complete application runtime evidence.

## Actual cold-start hold

The first guarded run uses only post-quota workspace `verification-workspace-b7a7cf461a1548a3adcd75f029e33948`, its private copied fake profiles, and approved Valkey pressure fixture on loopback port 17433 at immutable image `48332870af354a799964c0012ae1194a0bf2bf894eb508f945810596dc2d8d11`. It preserves the real 900,000 ms window, cap 128 and a new owned random namespace. It performs no pressure, restart, flush or namespace reset.

That run correctly blocks at `store-uptime`: child exit 2, 13 checks, observed uptime 608 seconds and remaining cold hold 292,000 ms. Parent and child boundary counters are zero; no native engine loads, application workers or database fixture writes occurred. Own-namespace cleanup completes without a reported failure. This is a blocked result, not a passing application test. Evidence inside the copy: `.cache/scalability/quota-shared-profile-47a768ec4ebc4c93b5324cad382a2072/shared-app-d8968a360d9248a28d1bf0fecea34729.json`; launcher `.cache/shared-app-launch-cfb344d956c54360be6de3d0baabc5a2/execution.json`.

The fake database was released during the real remaining hold for the root agent's exclusive inherited-memory suite run. That separate run completed all 24 suites, then explicitly released the database after normal cleanup. The shared run resumed only after that release; no copy was refreshed during either execution. This graph predates the separate dependency advisory updates discovered on 2026-10-27; its runtime results cannot certify the later dependency artifact.

## Complete authenticated application result

The resumed run passes at unchanged source `16d7803795fe7d688e90961ef38aeb3b46297dd22e33c8b053df5070672cedee`. Actual worker PIDs are 3328 and 22344, each binding to `127.0.0.1` on its own ephemeral port. The worker readiness handshake verifies the source hash and zero boundary counters. Both workers then finish their real drain checks and exit 0. The application parent loads the contained copied Prisma engine and records zero source-read/module/native escapes; the enclosing launcher independently records zero escapes and exits 0 without stderr.

The application reports 932 passing checks: its private report is written after 931 checks, and the final successful-status assertion adds the last check before console output. This count difference reflects report timing, not merged results from different runs.

| Policy | Limit | Previously consumed | Further accepted | Excess denied | Window ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Documents | 120 | 1 | 119 | 4 | 900000 |
| Reports | 5 | 0 | 5 | 4 | 900000 |
| Upload | 30 | 0 | 30 | 4 | 900000 |
| Mutation | 240 | 0 | 240 | 4 | 900000 |
| Failed login | 10 | 0 | 10 | 4 | 900000 |
| Authentication | 10 | 0 | 10 | 4 | 900000 |
| Session | 30 | 0 | 30 | 4 | 900000 |
| MFA | 200 | 1 | 199 | 4 | 900000 |

Every excess request returns 429 with positive `Retry-After`, including fabricated actor and forwarding headers. Actual counter reads equal each unchanged limit, and each remaining TTL is positive and no greater than 900,000 ms. Twelve additional successful student logins refund their own shared login counter back to zero. Authentication and permitted reads remain usable after the relevant write quotas are exhausted.

Real authorization checks deny foreign-event finance access, another student's protected evidence and a Finance Controller whose current assignment was revoked. The student owner receives the exact synthetic evidence bytes, and restoring the owned membership restores finance access. Successful finance document reads create exactly 119 authorization audits; report requests create exactly five owned reconciliation reports. Both application workers reject `/readyz` and malformed mutation input with 503 after draining starts, reach zero active work, close quotas/Prisma and exit successfully.

All known children, owned event/account records, synthetic evidence and enumerated own-namespace quota keys finish cleanup without a reported failure. The fake database was explicitly released to the root agent afterward. No container restart/pressure, database reseed, owner configuration/MFA action or application policy change occurred.

Evidence inside the copied workspace: `.cache/scalability/quota-shared-profile-47a768ec4ebc4c93b5324cad382a2072/shared-app-8803cbc593984c5eac6d992584b517e7.json` and `.cache/shared-app-launch-6f5eefc5b96f4c3682749b4e0caeabeb/execution.json`. The ignored explicit launcher is `.cache/scalability/run-shared-app-20261027.mjs` in the original repository; it compares source bytes before installing the copied guard, loads only the copied fake configuration helper/profile, constructs a clean memory-mode parent environment and passes the copied shared profile explicitly with `--profile`.

## Open gates

Application outage/recovery scheduling, affected browser flows, final updated-artifact/dependency/secret scans and production-window restart/crash/disk behavior remain open. The root agent's separate inherited-memory 24-suite result applies to this same pre-update graph; it does not replace shared-mode or later dependency verification. The current workers invoke actual `createApp` and quota startup, but do not start the production recovery scheduler; the separate pure scheduler checks do not substitute for a complete application outage test. Rollback stops only owned test children and restores the prior test artifact/configuration while preserving evidence and outstanding budgets. There is no fallback to local memory during a shared-store outage.
