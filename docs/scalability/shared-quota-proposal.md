# Shared rate-limit boundary proposal

Status: prepared for owner approval under mission rule4 (authentication/behavior changes). No dependency installed, auth code changed, shared service provisioned or owner configuration touched by this proposal.

## Reproduced failure and scope

Two process-local limiter factories each accept three requests for one fake identity: six total are accepted for a budget of three. The existing routes use these stores in `backend/src/config/rate-limit.ts:7`, `backend/src/middlewares/upload-guard.ts:20`, and `backend/src/middlewares/sensitive-action-limits.ts:8`. Adding replicas multiplies outer authentication, upload, mutation, document and report allowances. PostgreSQL-bound password/MFA failure budgets, session revocation and live event authority already remain authoritative and shared; those are preserved.

## Proposed implementation

Add a rate-limit-store adapter with explicit memory and shared modes, using the existing express-rate-limit middleware and its maintained Redis-compatible store. Preserve every current identity/IP/IPv6/trusted-proxy rule, skip condition, cookie/MFA/permission check and numeric window/budget: auth10, failed login10 with successful-request decrement, session30, MFA200, uploads30, mutations240, documents120, reports5 per15 minutes. Do not expand a campus NAT allowance without separately measured evidence/approval.

The shared service is an owned local Valkey9.1.2 container, pinned by reviewed official image digest after inspection, with authentication, private native secrets, internal-only network, memory/key-cardinality bounds, persistence/restart policy and no public socket. Rate keys use independent stable namespaces for each limiter and a separate protected HMAC key to keep raw account/IP identities out of the store. A quota counter never supplies session, permission, financial or MFA authority.

Proposed exact runtime dependencies, official registry metadata inspected2026-10-12:

| Dependency | Version / license | Reason |
| --- | --- | --- |
| @redis/client | 6.3.0 / MIT | Maintained client with supported lifecycle, bounded connection/command queues and deadlines; avoid a custom network protocol. |
| rate-limit-redis | 6.0.1 / MIT | Maintained express-rate-limit shared store supporting Valkey; inspect its pinned atomic script/expiry/decrement behavior instead of inventing custom quota crypto. |
| Valkey | 9.1.2 / BSD-3-Clause | Current official maintained release; one small local container now, shared adapter service later. |

Integrity pins will be retained in package-lock, install scripts disabled, actual tarball licenses/source and production dependency/image advisories reviewed before activation. [Official Valkey release](https://valkey.io/download/), [exact release license](https://raw.githubusercontent.com/valkey-io/valkey/9.1.2/COPYING), [store source](https://github.com/express-rate-limit/rate-limit-redis), [official client guide](https://redis.io/docs/latest/develop/clients/nodejs/). No paid service/account or additional download source is requested.

Shared mode has bounded connect/command/reconnect work, bounded in-flight/queued commands and strict response/TTL/counter validation. Store failure/timeout/invalid state denies a sensitive request with503/Retry-After; it never switches to a fresh process counter or accepts an uncertain increment. Counter exhaustion returns the current429 policy. Key namespaces and fixed expiry are tested; successful-login decrements cannot create negative counters or decrement a replacement window. Startup/drain connect and close only the owned adapter once. Memory mode remains for explicit isolated unit fixtures; a fleet requires shared mode and identical namespace/key configuration. No deployment or owner runtime activation is included.

## Proof and measurements required before a commit

1. Preserve the inherited security assertions and all24 backend/browser/PDF/type/source/advisory/secret gates. No owner MFA factor or password changes.
2. Real two-process HTTP comparison on the same fake identity/data/machine: old accepted6/budget3; new must accept exactly3 total, including parallel requests and separate service clients. Test identities/namespaces are isolated and never user-selected headers.
3. Auth success decrement, period-boundary delayed decrement, expiry/reset, duplicate/oversized/negative store replies, reconnect/namespace mismatch and IPv6/trusted-proxy negatives. An unrelated store key or another user's counter cannot authorize a request.
4. Kill/restart only the owned local service; prove configured shared mode returns503/Retry-After until its state is safely available, never bypasses to memory. Explicitly assess persistence/restart/eviction: losing counters must not silently reset a live security window.
5. Fixed same-data command/HTTP latency and memory measurements, cardinality/memory pressure, deadline and queue/backpressure proof. These are local adapter observations, not50k/VPS capacity. If anything regresses without a justified security improvement, record/revise/revert.

## Rollback and approval boundary

Activation is only in the isolated fake stack after approval. Original backend.env, data, roles, MFA, services3000/4000 and main remain unchanged. Stop only the owned shared-store/test processes and return the fake single-instance fixture to its previously tested memory mode; never use memory as an outage fallback in a deployed fleet. Preserve private files/evidence/data. A future deployment/cutover still needs its separately reviewed configuration/TLS/ACL/persistence/backup and failure gates.

Approval requested: implement and verify the shared quota adapter and its outage response on the perf branch/local fake stack, with the same allowances and stronger global enforcement. This changes outer authentication behavior across instances, so approval is required despite the existing distributed-hardening mission.
