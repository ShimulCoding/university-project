# Single-Server Launch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the app live for about 2,000 students on one rented 2 CPU / 4 GB server, with HTTPS, real email, virus-scanned uploads, tested backups, alerts and a measured registration rush.

**Architecture:**
- One Ubuntu LTS amd64 server runs Docker Compose. Caddy terminates HTTPS and routes `/api/*` and `/health` to the Express backend, and everything else to the Next.js frontend.
- PostgreSQL 16, ClamAV and the uploads volume sit only on a private Compose network.
- Unfinished multi-server work is parked on its own branch first. Verified security work is merged into `main`, and deployment builds from `main`.

**Tech Stack:** Docker Compose, Caddy 2, PostgreSQL 16, ClamAV `clamd`, Node 24 (existing pinned base), Next.js standalone output, Prisma 6.19.3 `migrate deploy`, `age` + `rclone` for backups, k6 (already installed), Node `node:test` for contract tests.

**Spec:** `docs/superpowers/specs/2026-12-01-launch-readiness-design.md`

## Global Constraints

- Follow `AGENTS.md`:
  - Commit from the repository root.
  - Alternate authors by inspecting the latest commit: `Nayem: ...` / `--author="Nayem <nayem692003@gmail.com>"` or `Shimul: ...` / `--author="Shimul <shimulc17@gmail.com>"`.
  - Push after each commit, then run `git status -sb`.
  - Task headings name a suggested author; the actual author is always the next one in the cycle after the latest commit.
- Never commit secrets, `.env` files, `.cache/`, uploads, backups or build output.
- Never weaken an existing control: MFA, upload scanning, TLS email, rate limits (10 sign-in/registration per IP per 15 min; uploads max 2 concurrent per process), runtime DB permissions.
- In production the backend must refuse to start without `CLAMD_HOST`, and must refuse insecure SMTP. Keep both.
- One backend process. No Valkey/Redis, no `QUOTA_STORE`. The parked draft requires Valkey in production; that draft must not reach `main`.
- `TRUST_PROXY_HOPS=1` (Caddy is the only proxy). `FRONTEND_URL=https://<domain>`. Frontend and `/api` share one origin.
- The server is amd64. Memory budget for 4 GB: postgres 768M, clamav 1536M, backend 512M, frontend 384M, caddy 64M.
- Only ports 22, 80 and 443 are reachable from the internet. Postgres (5432) and ClamAV (3310) are never published.
- Production starts from an empty database. Nothing is copied from the local development database. All secrets are newly generated.
- The owner creates and pays for accounts (server, domain, email provider, backup storage). Claude never enters credentials or payment details.
- Pass bar for the rush: 95% of requests under 1 s, no errors except intended 429/503. An upload 503 counts as acceptable only if the retry succeeds within 60 s.
- Docker commands run in the WSL `Ubuntu-24.04` Docker engine, as recorded in `docs/scalability/PLAN.md`.

## Review Focus

1. **Upload "busy" reply during the rush.** A student whose proof upload gets 503 must see a clear "try again" message, and a retry within 60 s must succeed. Tests: Task 9 rush metric `upload_retry_success`; Task 4 UI check of the 503 message.
2. **Many students behind one mobile-carrier address.** 429s must be counted and visible, not hidden as generic errors. Test: Task 9 reports 429 count per journey step; Task 8 alert runbook says what to do.
3. **Server reboot.** All services must come back without manual steps, and the app must not start before the database and ClamAV are ready. Test: Task 5 `restart-recovers` smoke step.
4. **Disk filling up from uploads and backups.** An alert must fire before the disk is full, and backups must prune by retention. Tests: Task 7 retention unit tests; Task 8 disk-alert check.
5. **ClamAV still loading signatures after start (about 1 minute).** Uploads must fail closed with a clear error during that window, never be stored unscanned. Test: Task 5 smoke step uploads before `clamd` is ready and expects rejection, with no file stored.

---

### Task 1: Park the unfinished multi-server work (Nayem)

**Files:** all currently uncommitted changes and untracked files in the working tree. These include:
- the `backend/src` quota wiring and `backend/src/security/`
- the quota verify scripts
- `infra/scalability/Backend.Dockerfile*`
- `third_party/`
- the scalability docs
- `docs/superpowers/specs/2026-11-19-direct-vendor-payment-design.md`
- the `package-lock.json` changes

**Interfaces:**
- Produces: branch `park/shared-quota-multi-server` on origin, containing every draft. `perf/world-class-scalability` with a clean working tree at `be10622`.

- [ ] **Step 1: List what will be parked.**
  - Run `git status --porcelain=v1 --untracked-files=all > "$SCRATCH/park-list.txt"`.
  - Check that no path is `.env*`, under `.cache/`, `uploads/` or `node_modules/`, or a build output (`dist/`, `.next/`).
  - Expected: none. If one appears, add it to `.git/info/exclude` and do not stage it.
- [ ] **Step 2: Run the secret scan on the files to park.** Use Gitleaks, as in earlier concerns: `gitleaks detect --no-git --source . --redact`, restricted to the park list. Expected: 0 findings.
- [ ] **Step 3: Create the park branch and commit there.**
  - Run `git switch -c park/shared-quota-multi-server`, then `git add -A`, then `git status --short`.
  - Expected: the list matches Step 1.
  - Commit with `Nayem: Added parked shared-quota multi-server drafts (unverified)` and push with `git push -u origin park/shared-quota-multi-server`.
- [ ] **Step 4: Return to the work branch and check it is clean.** Run `git switch perf/world-class-scalability` and `git status -sb`. Expected: `## perf/world-class-scalability...origin/perf/world-class-scalability` with no changes.

### Task 2: Verify `perf/world-class-scalability` and merge it into `main` (Shimul)

**Files:**
- Modify: `docs/PROJECT_STATE.md` (add one dated entry with the actual results and the launch direction).

**Interfaces:**
- Consumes: the clean branch from Task 1.
- Produces: `main` containing all verified security work. Later tasks branch from it.

- [ ] **Step 1: Backend checks.**
  - Following `docs/setup-notes.md` and `docs/PROJECT_STATE.md`, run in `backend`: `npm run build`, `npm run verify:types`, `npm run verify:project-audit`, `npm run verify:event-workspaces` (isolated fixtures; do not reseed an existing database).
  - Expected: each exits 0. Record the actual summary lines.
- [ ] **Step 2: Frontend checks.**
  - Run in `frontend`: `npm run build`, `npm run lint`, `npm run verify:client`, `npm run verify:pdf`, `npm run verify:ui`.
  - Expected: each exits 0.
- [ ] **Step 3: Production audit.** Run `npm audit --omit=dev`. Expected: 0 vulnerabilities. Any failure stops the task; report it.
- [ ] **Step 4: Record the results.**
  - Add the dated entry to `docs/PROJECT_STATE.md` with the actual results and limits.
  - Commit `Shimul: Added pre-merge launch verification record`, push, run `git status -sb`.
- [ ] **Step 5: Open the pull request.**
  - Run `gh pr create --base main --head perf/world-class-scalability --title "Security and verification work for launch" --body-file <summary>`.
  - The summary lists the security concerns merged and the Step 1–3 results.
- [ ] **Step 6: Owner merges.** Stop and ask the owner to merge the pull request (merge commit, no squash, so contributor history stays). After the merge, run `git switch main && git pull` and confirm the HEAD contains `be10622`.

### Task 3: Production backend and migrator images (Nayem)

Branch `launch/single-server` from the updated `main`. Use it for Tasks 3–9.

**Files:**
- Create: `infra/production/backend.Dockerfile`
- Create: `infra/production/backend.Dockerfile.dockerignore`
- Create: `scripts/production/verify-production-contracts.test.mjs`

**Interfaces:**
- Produces build targets in `infra/production/backend.Dockerfile`:
  - `runtime`: as today; non-root UID 10001; `CMD node /app/backend/dist/server.js`; uploads at `/var/lib/university-project/uploads`.
  - `migrator`: Prisma 6.19.3 CLI plus `backend/prisma/schema.prisma` and `backend/prisma/migrations/`; `ENTRYPOINT ["node","node_modules/prisma/build/index.js","migrate","deploy","--schema","backend/prisma/schema.prisma"]`. No app source, no seed.
- Produces test helper `composeConfig()` in the test file; Task 5 extends it. It returns the parsed JSON of `docker compose -f infra/production/compose.yaml --env-file infra/production/env.example config --format json`.

- [ ] **Step 1: Write the failing contract tests.** Use `node:test`, reading the Dockerfile text:
  - `backend image has no redis or quota draft`: asserts the Dockerfile text has no `redis`, `third_party/licenses/redis`, or `verify-backend-build-contracts`.
  - `backend runtime runs as non-root`: asserts `USER 10001:10001` is in the `runtime` stage.
  - `migrator target exists and only migrates`: asserts a `FROM ... AS migrator` stage whose ENTRYPOINT contains `migrate`, `deploy`, and no `seed` or `db push`.
- [ ] **Step 2: Run the tests and see them fail.** Run `node --test scripts/production/`. Expected: FAIL (file not found).
- [ ] **Step 3: Write the Dockerfile.**
  - Copy `infra/scalability/Backend.Dockerfile` from the park branch: `git show park/shared-quota-multi-server:infra/scalability/Backend.Dockerfile`.
  - Remove the Redis license copy and checks, and the `verify-backend-build-contracts.mjs` steps.
  - Keep the tracked `scripts/scalability/verify-runtime-dependencies.mjs` runtime check, and all digest pins, hash checks and the amd64 assertion.
  - Add the `migrator` stage from `builder` (it already has the Prisma CLI).
  - Write the matching `.dockerignore` allowlist, including `backend/prisma/migrations/`.
- [ ] **Step 4: Run the tests and see them pass.** Run `node --test scripts/production/`. Expected: PASS.
- [ ] **Step 5: Build both targets.**
  - Run `docker build -f infra/production/backend.Dockerfile --target runtime -t mu-backend:launch .` and the same with `--target migrator -t mu-migrator:launch`.
  - Expected: both succeed. `docker run --rm mu-backend:launch` exits non-zero with the env validation error naming the missing settings, without printing values.
- [ ] **Step 6: Commit.** `Nayem: Added production backend and migrator images`, then push and run `git status -sb`.

### Task 4: Production frontend image (Shimul)

**Files:**
- Modify: `frontend/next.config.ts` (add `output: "standalone"`)
- Create: `infra/production/frontend.Dockerfile`
- Create: `infra/production/frontend.Dockerfile.dockerignore`
- Test: `scripts/production/verify-production-contracts.test.mjs` (add tests)

**Interfaces:**
- Produces image `mu-frontend:launch`:
  - build arg `NEXT_PUBLIC_API_BASE_URL` (for example `https://localhost/api`, or `https://<domain>/api` in production)
  - listens on 3000 as a non-root user
  - runs `node server.js` from the standalone output

- [ ] **Step 1: Write the failing tests.**
  - `frontend uses standalone output`: `frontend/next.config.ts` contains `output: "standalone"`.
  - `frontend image is non-root and has no dev server`: the Dockerfile has a non-root `USER` and does not contain `next dev`.
  - `frontend API URL is a build argument`: `ARG NEXT_PUBLIC_API_BASE_URL` is present and has no default.
- [ ] **Step 2: Run the tests and see them fail.** Run `node --test scripts/production/`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - Add `output: "standalone"`.
  - Write a multi-stage Dockerfile on the same pinned Node 24.22.1 base: `npm ci --workspace frontend --ignore-scripts`, `next build`, then copy `.next/standalone`, `.next/static` and `public`.
  - Use `docs/scalability/frontend-build-plan.md` from the park branch only as a reference.
- [ ] **Step 4: Run the tests, the frontend checks and the build.**
  - Run `node --test scripts/production/`: PASS.
  - In `frontend`, run `npm run build && npm run verify:client && npm run verify:ui`: all exit 0. Standalone output must not change UI behaviour.
  - Run `docker build -f infra/production/frontend.Dockerfile --build-arg NEXT_PUBLIC_API_BASE_URL=https://localhost/api -t mu-frontend:launch .`: success.
- [ ] **Step 5: Check the upload-busy message (Review Focus 1).**
  - Confirm the payment-proof upload screen shows the backend's 503 message, "Uploads are busy. Please retry shortly.", or an equivalent clear retry instruction.
  - If it shows a generic error, add a UI test in `frontend/scripts/verify-ui.tsx` asserting the retry text for a 503 response, and fix the screen.
- [ ] **Step 6: Commit.** `Shimul: Added production frontend image`, then push and run `git status -sb`.

### Task 5: Compose stack, Caddy, database roles and local smoke test (Nayem)

**Files:**
- Create: `infra/production/compose.yaml`
- Create: `infra/production/Caddyfile`
- Create: `infra/production/env.example` (placeholders only)
- Create: `infra/production/db-roles.sh`
- Create: `scripts/production/smoke-local.sh`
- Create: `scripts/production/fixtures/eicar.txt`. This is the standard, harmless EICAR antivirus test string.
- Test: `scripts/production/verify-production-contracts.test.mjs` (add tests)

**Interfaces:**
- Consumes: the images from Tasks 3 and 4.
- Produces Compose services:
  - `caddy` (publishes `80:80`, `443:443`)
  - `frontend`
  - `backend`
  - `db` (postgres:16, pinned by digest)
  - `clamav` (official `clamav/clamav` 1.4, pinned by digest)
  - `migrate` (profile `ops`, image `mu-migrator:launch`)
- Produces volumes `pgdata`, `uploads`, `clamav-db`, `caddy-data`, and one internal network `private`.
- Caddy site address comes from `SITE_ADDRESS` (`localhost` locally, the real domain in production).
- Produces `infra/production/db-roles.sh`. It runs `docs/security-runtime-grants.sql` with `database_name`, `runtime_role=mu_runtime`, `migration_role=mu_owner`, `operator_role=mu_owner` and `reviewed_policy=2026-10-12-column-grants-v1`, then sets the runtime password from `RUNTIME_DB_PASSWORD`.

- [ ] **Step 1: Write the failing contract tests.** Use `composeConfig()` from Task 3:
  - `only caddy publishes ports`: every service except `caddy` has no `ports`; `caddy` publishes exactly 80 and 443.
  - `memory limits match budget`: postgres 768M, clamav 1536M, backend 512M, frontend 384M, caddy 64M.
  - `backend production settings`:
    - `NODE_ENV=production`, `TRUST_PROXY_HOPS=1`, `CLAMD_HOST=clamav`
    - `DATABASE_URL` user is `mu_runtime`, not `mu_owner`
    - no `QUOTA_STORE` and no redis service
  - `restart policies`: every long-running service has `restart: unless-stopped`.
  - `startup order`: `backend` depends on `db` (`service_healthy`) and `clamav` (`service_healthy`).
  - `caddy routes`: the Caddyfile sends `/api/*` and `/health` to `backend:4000` and everything else to `frontend:3000`, and does not trust incoming `X-Forwarded-For`.
- [ ] **Step 2: Run the tests and see them fail.** Run `node --test scripts/production/`. Expected: the new tests FAIL.
- [ ] **Step 3: Write the files.**
  - `compose.yaml`, `Caddyfile` and `env.example` with placeholders like `replace-with-generated-secret`. The backend refuses template values.
  - `db-roles.sh`: follow `docs/security-operator-handoff.md` and `docs/scalability/runtime-cutover-sql-review.md`.
- [ ] **Step 4: Run the contract tests.** Run `node --test scripts/production/`. Expected: PASS.
- [ ] **Step 5: Write `scripts/production/smoke-local.sh`.**
  - It brings the stack up with a generated throwaway env file in `$SCRATCH`.
  - It runs `migrate` and then `db-roles.sh`.
  - It asserts each of these, printing PASS/FAIL per line:
    - `https://localhost/health` returns 200 through Caddy (use `-k` for the local certificate).
    - `https://localhost/` returns the frontend.
    - The runtime role cannot run `CREATE TABLE x()`, and the error is "permission denied".
    - **Review Focus 5:** an upload before `clamd` is ready is rejected, and no file appears in the uploads volume.
    - After `clamd` is healthy, uploading `eicar.txt` as a payment proof is rejected and nothing is stored. Use a student created through `POST /api/auth/register`.
    - A clean small PDF upload is accepted and stored.
    - **Review Focus 3, `restart-recovers`:** after `docker compose restart`, `/health` returns 200 again within 120 s with no manual step.
  - It ends with `docker compose down -v` (throwaway volumes only).
- [ ] **Step 6: Run the smoke test.** Run `bash scripts/production/smoke-local.sh`. Expected: every line PASS. Record the actual output, plus peak `docker stats` memory per service.
- [ ] **Step 7: Commit.** `Nayem: Added single-server compose stack and smoke test`, then push and run `git status -sb`.

### Task 6: First System Admin on an empty production database (APPROVAL GATE)

`prisma/seed.ts` refuses production mode and non-loopback databases (`backend/src/utils/local-seed-policy.ts:assertLocalSeedEnvironment`). The runtime image has no seed tooling. Getting around those checks would weaken them, so a dedicated command is needed. That is a security change.

- [ ] **Step 1: Stop and ask the owner for approval.**
  - Show the owner this proposal: a compiled operator command `backend/src/operator/create-first-admin.ts`, run as `node dist/operator/create-first-admin.js` in a one-off `backend` container.
  - The command reads `FIRST_ADMIN_FULL_NAME`, `FIRST_ADMIN_EMAIL` and `FIRST_ADMIN_PASSWORD` from the environment.
  - It creates exactly one `SYSTEM_ADMIN` through `governanceTransaction`, with an audit entry.
  - It refuses if any user already exists.
  - It reuses `seedPassword` rules and never prints the password.
  - MFA enrollment then follows the existing flow.
  - Do not continue without a clear yes. If the owner declines, record that and ask how they want the first admin created.
- [ ] **Step 2 (after approval): Write the failing tests.** File `backend/scripts/verify-first-admin.ts`, run against the isolated fake database, as the other verifiers do:
  - `creates one admin on empty database`
  - `refuses when any user exists`
  - `rejects template or short passwords`
  - `writes an audit entry`
  - `output contains no password`
- [ ] **Step 3: Implement `createFirstAdmin(env: NodeJS.ProcessEnv): Promise<{ adminId: string }>`** in `backend/src/operator/create-first-admin.ts`, with a small CLI wrapper in the same file. Run the tests: PASS. Also run `npm run verify:types` and `npm run verify:security-bootstrap`: both PASS.
- [ ] **Step 4: Add the admin step to `smoke-local.sh`.** Create the first admin, assert that a second run refuses, and assert that login reaches MFA enrollment. Run the smoke test: all PASS.
- [ ] **Step 5: Commit** with the next author in the cycle, as `<Name>: Added first admin operator command`. Push and run `git status -sb`.

### Task 7: Backups and restore drill

**Files:**
- Create: `infra/production/backup/backup.sh`
- Create: `infra/production/backup/restore.sh`
- Create: `infra/production/backup/retention.mjs`
- Create: `infra/production/backup/retention.test.mjs`
- Create: `infra/production/backup/mu-backup.service` and `infra/production/backup/mu-backup.timer`

**Interfaces:**
- Produces `selectExpired(names: string[], now: Date): string[]` in `retention.mjs`. File names look like `mu-YYYY-MM-DD.tar.age`. It keeps the newest 14 dailies plus the newest backup in each of the last 8 ISO weeks, and returns the rest.
- `backup.sh`:
  - takes `pg_dump -Fc` from `db` as `mu_owner` and archives the `uploads` volume
  - combines both into one tar, encrypted with `age` to the owner's public key in `BACKUP_AGE_RECIPIENT`
  - copies it with `rclone` to `BACKUP_REMOTE`
  - deletes `selectExpired(...)` remote files
  - exits non-zero on any failure
- `restore.sh <file>` restores into a fresh stack.

- [ ] **Step 1: Write the failing tests** in `retention.test.mjs`:
  - `keeps 14 newest dailies`
  - `keeps one per week for 8 weeks`
  - `returns older files`
  - `ignores unrelated names`
  - `empty list returns empty`

  These cover Review Focus 4.
- [ ] **Step 2: Run** `node --test infra/production/backup/`. Expected: FAIL.
- [ ] **Step 3: Implement `selectExpired`, `backup.sh`, `restore.sh` and the systemd timer** (`OnCalendar=*-*-* 02:30:00`, `Persistent=true`).
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Restore drill on the local stack.**
  - Seed fake data through the API: one student and one uploaded proof.
  - Run `backup.sh` to a local `rclone` remote in `$SCRATCH`.
  - Run `docker compose down -v`, then `restore.sh`.
  - Assert: the student can sign in, the event is listed, and the proof's SHA-256 matches the original.
  - Write the actual steps and timing to `docs/production/restore-runbook.md`.
- [ ] **Step 6: Commit** with the next author, as `<Name>: Added encrypted backups and restore runbook`. Push and run `git status -sb`.

### Task 8: Server setup, email and alerts (owner and Claude together)

**Files:**
- Create: `docs/production/server-setup.md`
- Create: `docs/production/alerts.md`
- Create: `infra/production/disk-check.sh`

**Interfaces:**
- `disk-check.sh` exits 1 and pings `ALERT_URL` when root filesystem use reaches 80% or more. It runs every 15 minutes from cron.

- [ ] **Step 1: Write `server-setup.md`.** It covers:
  - Ubuntu 24.04 LTS amd64, 2 CPU / 4 GB
  - SSH keys only, password login off
  - `ufw` allowing 22, 80 and 443 only
  - `unattended-upgrades`
  - Docker Engine from the official repository
  - a root-only `/opt/mu/.env` (mode 0600)
  - DNS A record for the domain
  - SPF and DKIM records from the email provider
  - generating each secret with `openssl rand -base64 48`
- [ ] **Step 2: Owner creates the accounts.**
  - Stop and ask the owner to create the server, domain DNS, email provider and backup storage accounts.
  - Recommend one low-cost option for each, and say what each costs.
  - The owner puts the secrets in `/opt/mu/.env` themselves.
- [ ] **Step 3: Deploy to the server.**
  - Build or pull the images on the server, then run `migrate`, `db-roles.sh` and `docker compose up -d`.
  - Expected: `https://<domain>/health` returns 200 with a valid certificate.
  - From an outside machine, `nc -z <server> 5432` and `nc -z <server> 3310` both fail.
- [ ] **Step 4: Real email check.**
  - Trigger a password reset for a test mailbox the owner controls. The reset email must arrive within 2 minutes.
  - The headers must show the TLS connection passed, and both SPF and DKIM passing.
- [ ] **Step 5: Alerts.**
  - Set up an external uptime monitor on `https://<domain>/` and `https://<domain>/health` (1-minute interval, alert to the owner).
  - Install the `disk-check.sh` cron job.
  - Test the down alert: stop the backend for 3 minutes. The alert arrives; start it again.
  - Test the disk alert: run `disk-check.sh` with a temporary 1% threshold. The alert arrives.
  - Record the results in `alerts.md`. Add the 429 guidance for Review Focus 2: if the 429 rate during real registration is above 1% of requests, report it to the owner. Do not change limits.
- [ ] **Step 6: Commit** with the next author, as `<Name>: Added server setup and alert runbooks`. Push and run `git status -sb`.

### Task 9: Registration-rush test on the real server

**Files:**
- Create: `scripts/production/k6/registration-rush.js`
- Create: `docs/production/rush-test-report.md`

**Interfaces:**
- Inputs (environment variables): `BASE_URL` (default `http://backend:4000/api`), `EVENT_ID`, `STUDENTS=2000`.
- Runs from a k6 container on the server's `private` network, straight to `backend:4000`. Each journey sends a unique `X-Forwarded-For: 10.<a>.<b>.<c>`. This is exactly what Caddy sends with `TRUST_PROXY_HOPS=1`, so each student counts as a separate address, as on mobile data. No limit or app setting changes.
- Each journey:
  1. `POST /api/auth/register` with a fake student: unique `studentId`, `batch`, `department`, `section`, email `rush-<n>@example.test`.
  2. `POST /api/registrations` with `{ eventId, studentId }`.
  3. `POST /api/payments/registrations/:registrationId/proofs` with a 300 KB fake JPEG. On a 503, retry after 10 s, at most 5 times.
- Custom metrics:
  - `upload_retry_success` (rate)
  - `status_429` and `status_503`, tagged by step
  - `journey_duration`
- Schedule (`ramping-arrival-rate`):
  - 10 journeys/s for 60 s (600 students)
  - then 2.34/s for 600 s (about 1,400 students)
  - Total 2,000. Set `maxVUs: 400`.

- [ ] **Step 1: Prepare the server with fake data only, before launch.**
  - Using the System Admin from Task 6, create one open event with a fee through the real UI, and note its `EVENT_ID`.
  - No real students may be on the system yet.
- [ ] **Step 2: Write the script and run a dry run.** Run with `STUDENTS=20` and a 20-journey schedule. Expected: 20 complete journeys, 0 unexpected errors.
- [ ] **Step 3: Run the full rush and collect metrics.**
  - Run the 2,000-student run while recording `docker stats` every 5 s to `$SCRATCH`.
  - Expected thresholds (k6 `thresholds`):
    - `http_req_duration{step:register,registration}` p(95) < 1000 ms
    - `upload_retry_success` > 0.99
    - `http_req_failed` < 0.01, counting only statuses other than 429/503
  - Record p50/p95/p99 per step, 429/503 counts, peak CPU and RAM per service (with ClamAV separate), and the first bottleneck.
- [ ] **Step 4: If a threshold fails.**
  - Write the bottleneck and a proposed fix to the report.
  - If the fix touches a safety limit (such as upload concurrency 2), stop and ask the owner. Otherwise apply the fix, rerun, and record both runs.
- [ ] **Step 5: Wipe the test data.**
  - Run `docker compose down`, remove only the `pgdata` and `uploads` volumes, then bring the stack back up with `migrate` and `db-roles.sh`.
  - Recreate the first admin (Task 6). Confirm the users table holds only that admin.
- [ ] **Step 6: Commit** the script and report with the next author, as `<Name>: Added registration rush test and results`. Push and run `git status -sb`.

### Task 10: Launch and merge the launch branch

**Files:**
- Modify: `docs/PROJECT_STATE.md`
- Create: `docs/production/launch-checklist.md`

- [ ] **Step 1: Write `launch-checklist.md`.** Each item links to its evidence:
  - images built from `main`
  - smoke PASS
  - backup and restore drill PASS
  - real email PASS
  - alerts PASS
  - rush report PASS
  - data wiped
  - first admin's MFA enrolled
- [ ] **Step 2: Open the launch pull request.** Open a PR from `launch/single-server` to `main`. Owner merges.
- [ ] **Step 3: Owner opens to students.**
  - The owner enrolls MFA for staff, creates event teams, then announces the site.
  - Claude watches the first real registration: 429/503 counts from the backend logs, and alerts. Report against Review Focus 1 and 2.
- [ ] **Step 4: Record what actually happened.** Add the actual launch results to `docs/PROJECT_STATE.md`. Commit with the next author, push, run `git status -sb`.
