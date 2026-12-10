# Launch Readiness Design (Single Rented Server)

Status: draft, awaiting owner approval. Nothing in this document has been built.

## Why this exists

Real students and staff will start using the app soon. There is no fixed deadline. The expected audience is about **2,000 students**. The busiest moment is **when an event's registration opens**.

Since Oct 12, development has gone into a 50,000-user scalability effort on `perf/world-class-scalability`. That effort produced valuable security fixes. Its remaining work only matters when several backend servers run at once:

- shared request limits
- outage drills
- the 50k capacity proof

`main` has not changed since `816d7d6` (Oct 11), so users would get none of those fixes today.

Success means:

1. Students and staff use the app on a public HTTPS address, and the registration rush stays responsive.
2. Password reset and sign-in emails actually arrive.
3. Uploaded payment proofs and evidence are virus-scanned before they are stored.
4. If the server dies, the data can be brought back from a backup that has already been restored once in practice.
5. The owner learns the app is down from an alert, not from a student.

## Goals

- Park the unfinished multi-server work safely, without losing any of it.
- Bring the finished, verified security fixes into `main`.
- Run the whole app on one rented server (2 CPU / 4 GB RAM, about $10–25/month): frontend, backend, PostgreSQL and ClamAV.
- Serve it over HTTPS on a real domain.
- Send real email through an authenticated provider using TLS, which the app already requires.
- Take a nightly backup of the database and uploaded files to storage off the server, and complete one practice restore.
- Add basic uptime alerting.
- Run one registration-rush test sized to 2,000 students on the real server size, and record the result.

## Non-goals

- Running several backend servers, the shared Valkey limit store, or the 50,000-user proof. These are parked, not deleted.
- New features. The direct vendor payment design (`2026-11-19-direct-vendor-payment-design.md`) stays a separate decision after launch.
- Managed hosting platforms, Kubernetes, CDNs or autoscaling.
- Rewriting the app or changing its permission rules.

## Anti-goals (failures even if it "works")

- Real student data or payment evidence exposed: an open database port, a public ClamAV port, backups readable by others, or secrets in Git.
- Launching on code that lacks the security fixes already made on the branch.
- Losing the parked multi-server work.
- Backups that have never been restored.
- Weakening any existing security control (MFA, upload scanning, TLS email, rate limits, runtime database permissions) to make deployment easier.

## Constraints

- Follow `AGENTS.md`:
  - alternating Shimul/Nayem commits
  - backend authorization
  - verification commands before claiming results
  - no secrets, uploads or build output in commits
- In production the app refuses to start without `CLAMD_HOST` and refuses insecure email. Keep both behaviours.
- Rate limits use the single-instance memory store (`QUOTA_STORE` default for one server). This is correct for one backend process.
- Bring the runtime database role and migration role into use with `docs/security-runtime-grants.sql` / `docs/security-operator-handoff.md`. The app must not run as the database owner.
- Server size is 2 CPU / 4 GB. ClamAV needs about 1–1.5 GB of RAM for signatures, so memory is the tightest resource.
- Paid accounts (server, domain, email provider, backup storage) are created and paid for by the owner, not by Claude.

## Approaches considered

| Approach | Trade-off | Decision |
| --- | --- | --- |
| **A. Launch on one server now** | Fastest path to real users with all security fixes. The 50k proof waits, which is fine at 2,000 users. | **Chosen by owner** |
| B. Finish the multi-server outage tests first, then launch | Weeks of extra work that only helps with several servers. | Rejected |
| C. Launch from today's `main` | Fastest, but `main` is from Oct 11 and misses the security fixes, including a critical Next.js advisory and parser crash bugs. | Rejected |

Hosting options considered:

| Option | Trade-off | Decision |
| --- | --- | --- |
| **Rented server ($10–25/mo)** | Full control. All parts (including ClamAV) fit on one machine and match the existing Docker work. The owner applies updates. | **Chosen by owner** |
| University server | Free, but IT controls the rules and might not allow Docker or ClamAV. | Rejected |
| Managed platforms | Less upkeep, but ClamAV and stored uploads fit poorly and cost grows. | Rejected |

## The design

### 1. Park the multi-server work

- Commit the current uncommitted shared-limit, Docker image and documentation drafts to a new branch, `park/shared-quota-multi-server`, as they are. Mark them as unverified drafts in the commit message. Push that branch.
- Exclude anything secret, generated or under `.cache/`.
- `perf/world-class-scalability` then contains only committed, verified work.

### 2. Bring verified work into `main`

- Open a pull request from `perf/world-class-scalability` (56 commits, all individually verified) into `main`.
- Before merging, run the project-wide checks from `AGENTS.md` on that branch:
  - backend: `verify:project-audit`
  - frontend: `verify:client`, `verify:pdf`, `verify:ui`
  - browser flows: the isolated `verify:event-workspaces` fixtures
- Merge only if they pass. Record the actual results.
- Deploy from `main` from then on.

### 3. One-server layout

One Ubuntu LTS server running Docker Compose:

```
Internet ──HTTPS 443──► Caddy (automatic Let's Encrypt certificates)
                           ├─► frontend (Next.js, port 3000, private)
                           └─► backend  (Express /api, port 4000, private)
                                   ├─► PostgreSQL 16 (private network only)
                                   ├─► ClamAV clamd (private network only)
                                   └─► uploads volume (private)
```

- Only ports 80/443 (web) and 22 (SSH with key login only) are open on the firewall.
- `TRUST_PROXY_HOPS=1`, because Caddy is the one proxy in front.
- `FRONTEND_URL` is the real HTTPS domain.
- Secrets live in a root-only `.env` on the server, never in Git.
- The backend image is a cleaned copy of the draft `infra/scalability/Backend.Dockerfile`, with the shared-limit (Redis client) pieces and untracked verifier steps removed. The production compose file and frontend image are new. They all go under `infra/production/`.
- The frontend and `/api` are served from one origin (same domain), as `docs/security-operator-handoff.md` requires.
- The server is amd64 (x86), because the image only builds on that.
- PgBouncer is left out at this size. A single backend's Prisma pool is enough for 2,000 users, so it is not needed now.

### 4. Real email

- Use an authenticated transactional email provider that supports SMTP over TLS (port 587 STARTTLS or 465).
- Set up SPF/DKIM on the domain so mail is not marked as spam.
- Verify by sending a real password-reset mail to a test mailbox.

### 5. Backups and restore

- Nightly: run `pg_dump` (compressed) of the database and an archive of the uploads volume.
- Encrypt both and copy them to storage off the server, for example S3-compatible object storage.
- Keep 14 daily and 8 weekly copies.
- Practice restore once before launch: restore into a fresh database on a scratch machine, then confirm that sign-in works, an event is visible, and an uploaded file opens. Write the steps down as a runbook.

### 6. Alerts

- External uptime check on the public site and the backend health endpoint, sending alerts to the owner's email or phone.
- Disk-space warning on the server, since uploads and backups grow.

### 7. Registration-rush test

- Run against the real server (or an identical one) with fake data only, never real student accounts.
- Simulate 2,000 students opening an event and registering within about 10 minutes, with a short spike at the start. Use k6, which is already installed.
- Record:
  - response times (median and 95th percentile)
  - error rate
  - CPU and RAM use, including ClamAV
- The pass bar is roughly: 95% of requests under 1 second and no errors other than the intended rate-limit responses.
- If the bar fails, fix the first bottleneck found before launch.

The rush includes **payment-proof uploads**, because students upload proof as they register. So:

- The test includes uploads at the same time, scanned by the real ClamAV.
- ClamAV memory and CPU are recorded separately.
- The app scans at most 2 uploads at a time per process and answers others with a "busy, try again" 503. In the test, a busy reply counts as acceptable only if the student's retry succeeds within about a minute and the frontend tells them clearly to retry. Otherwise it is a failure.
- If uploads are the bottleneck, the builder proposes the change (for example a higher scan limit with measured memory). It is not applied without owner approval, because the limit is an existing safety control.

Students mostly use their own mobile data, not one campus network. So per-IP limits (10 sign-in/registration attempts per 15 minutes) are not expected to block whole groups.

Mobile carriers can still put many phones behind a shared address (carrier-grade NAT). The rush test and the first real registration watch the rate of "too many requests" replies. If real students hit them, the builder reports it to the owner instead of loosening limits silently.

### 8. Fresh database and first admin

- Production starts from an **empty database**. Run the migrations, then create the first System Admin. Nothing is copied from the owner's local development database: no demo accounts, test data or local MFA secrets. The production `MFA_ENCRYPTION_KEY` and JWT secrets are new.
- The local bootstrap refuses production and remote requests, which is correct. Create the first admin with the existing admin seed tooling as a one-time step. Run it from a separate operator container on the server's private network, then remove that container.
- If the seed tooling cannot run there without weakening a check, the builder proposes a small dedicated production admin-creation command. It is not built until the owner approves it, because it is a security change.

### 9. Launch steps

1. Create the first System Admin (section 8) and enroll its MFA.
2. Create staff accounts and event teams. Enroll MFA for privileged staff.
3. Open to students.

## Decided by the owner

- Approach A: launch on one server now.
- Rented server at about $10–25/month.
- About 2,000 students; busiest moment is event registration, and students upload payment proof during it.
- Students mostly don't share campus Wi-Fi.
- The owner buys and controls the domain, and with it DNS, HTTPS certificates and email sender settings (SPF/DKIM).
- No deadline.

## Claude's calls (owner to confirm when approving)

- Start with a fresh, empty production database (section 8). The owner was asked and has not answered yet; this is the simpler and safer default.
- The parked Docker draft stays on the park branch. A cleaned copy without the shared-limit pieces is made under `infra/production/`.

## Left to the builder

- Exact choice of the server provider, email provider and backup storage within the constraints above. Recommend low-cost, reputable options and let the owner create the accounts.
- Caddy versus nginx. Caddy is preferred for automatic HTTPS.
- Exact backup script, encryption tool and alerting service.
- k6 script details, reusing `docs/scalability/phase-2-workload-plan.md` where it fits.
- Whether to keep the frontend's standalone build plan from `docs/scalability/frontend-build-plan.md`.
