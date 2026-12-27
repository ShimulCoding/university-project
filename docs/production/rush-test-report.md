# Registration-rush test report

Scenario (`scripts/production/k6/registration-rush.js`, runner `scripts/production/rush.sh`). Each student:
1. signs up,
2. registers for one open event,
3. uploads a 300 KB payment proof, retrying after 10 s on "uploads busy" (503), at most 5 times.

The full run is 2,000 students: 600 in the first minute, then 1,400 over ten minutes. The test runs on the private network straight to the backend. It gives every student their own `X-Forwarded-For`, exactly what Caddy sends, so per-address limits behave as they would on separate phones. No limit or setting is changed.

Pass bar:
- 95% of sign-up and registration requests under 1 s
- under 1% unexpected errors (anything other than intended 429/503)
- over 99% of proofs uploaded, counting retries

## Local dry runs (WSL Docker on the development laptop, fake data)
These dry runs prove the test works and found two launch bugs. They are **not** capacity measurements for the real 2 CPU / 4 GB server.

| Run | Students | Result |
| --- | --- | --- |
| Before fixes | 20 | 1–2 sign-ups failed with 409 "The record changed concurrently"; sign-up p95 about 2.3 s |
| Before fixes | 50 | all completed; 15 database serialization cancellations, at least 6 of them in sign-up |
| After sign-up fix (`679708e`) | 50 | no sign-up failures and no sign-up cancellations; 1 event registration failed with 409 |
| After registration fix (`b80a4b1`) | 50 | **0 unexpected errors; 50/50 sign-ups, registrations and uploads**; 4 busy uploads all succeeded on retry; registration p95 0.32 s; 6 remaining cancellations, all in the upload step and absorbed by retries |

### Fixes made (both owner-approved, 2026-12-12)
1. **Student self sign-up** now uses `sessionTransaction` (RepeatableRead), like sign-in.
   - Before, unrelated serializable registrations and uploads cancelled it until its retries ran out.
   - Unique indexes still refuse duplicate Student IDs and emails. The smoke test checks this: two sign-ups with the same Student ID at the same instant give exactly one 201 and one 409.
2. **Event registration** now uses `eventRegistrationTransaction`.
   - The event's row is locked first, then READ COMMITTED gives every later statement a fresh snapshot, so registrations for the same event take turns.
   - Smoke test, 30 simultaneous registrations: a capacity-10 event gets exactly 10 accepted and 20 "capacity reached"; an event with no limit accepts all 30. Before the fix, 3 of 30 failed.

### Still above the bar locally
Sign-up p95 is about 1.5 s. The main cost is password hashing (bcrypt cost 12, the app default), which protects passwords if the database leaks. Measure it on the real server before any change. Lowering the cost would be a security decision for the owner.

## Real-server run (to do, before launch)
1. On the server, with fake data only, the System Admin creates one open event with a fee through the app. Note its id.
2. Run a dry run first:
   ```
   EVENT_ID=<id> SITE=<domain> STUDENTS=20 bash scripts/production/rush.sh
   ```
3. Then the full run, with `STUDENTS=2000`. Record:
   - p50/p95/p99 per step
   - 429/503 counts
   - peak CPU and RAM per service from `stats.txt` (ClamAV separately)
   - the first bottleneck
4. Wipe the test data before launch:
   ```
   docker compose down
   docker volume rm mu-launch_pgdata mu-launch_uploads
   ```
   Then bring the stack up again: migrate, run `db-roles.sh`, `up -d`, and `create-first-admin.sh`.
