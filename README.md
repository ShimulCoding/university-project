# MU CSE Financial Transparency Platform

MU CSE Financial Transparency Platform is a full-stack academic project for event finance transparency, audit-friendly internal workflows, and public-safe publication. It separates public visibility from protected internal operations such as payment proof review, approval decisions, complaint routing, reconciliation, and audit logging.

## Completed Scope
- Public event discovery and event details
- Student registration, registration status, and payment proof submission
- Finance-side payment verification queue
- Manual income records for non-registration event income
- Budget versions and budget-item revision history
- Budget requests and expense requests
- Expense records for settled spending
- Approval queue with approve, reject, and return decisions
- Complaint submission, routing, escalation, resolve, and close flow
- Reconciliation generation, review, finalization, and warning display
- Public financial summary publication based on finalized reconciliation
- Protected audit log views
- Global System Admin governance plus isolated event-team workspaces
- Demo-safe seed and runtime verification helpers
- Optional student list that sign-up is checked against, so nobody can take another student's ID
- Students can cancel their own registration until they send a payment proof
- CSV downloads of an event's registrations and accounts, each one recorded in the audit log
- Optional emails when a payment proof is accepted or rejected
- Production setup for one server: HTTPS, virus-scanned uploads, encrypted backups, one-command updates

![Checks](https://github.com/ShimulCoding/university-project/actions/workflows/checks.yml/badge.svg)

## Tech Stack
- Frontend: Next.js, TypeScript, Tailwind CSS, shadcn-style component layer
- Backend: Node.js, Express, TypeScript
- Database: PostgreSQL
- ORM: Prisma
- Auth: credentials auth with JWT access and refresh tokens
- Access control: backend-enforced RBAC
- File handling: local uploads in development with DB metadata only

## Repository Structure
```text
E:\4.1\WEB +PROJECT\University-project
|-- frontend\
|   |-- src\app\                # Next.js routes
|   |-- src\components\         # UI, shell, student, public, internal components
|   |-- src\lib\                # API helpers, access helpers, formatters
|   `-- src\types\              # Shared frontend types
|-- backend\
|   |-- prisma\                 # Prisma schema, migration, base seed
|   |-- scripts\                # Demo seed and verification scripts
|   |-- src\config\             # Env, Prisma, auth, uploads config
|   |-- src\middlewares\        # Auth, RBAC, validation, error handling
|   |-- src\modules\            # Domain modules
|   |-- src\storage\            # Storage adapter abstraction
|   `-- src\utils\              # Shared backend helpers
|-- docs\                       # Final handoff and setup docs
|-- diagrams\                   # Optional diagrams for submission
|-- database\                   # Optional DB notes and exports
|-- package.json                # Root npm workspace config
`-- package-lock.json           # Single lockfile for the whole repo
```

## Prerequisites
- Node.js 22+ and npm
- PostgreSQL running locally
- A PostgreSQL database named `mu_cse_transparency`

## Environment Files
### Frontend
Copy:
`frontend/.env.example` -> `frontend/.env.local`

Required variable:
- `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api`

### Backend
Copy:
`backend/.env.example` -> `backend/.env`

Required variables:
- `NODE_ENV`
- `PORT`
- `FRONTEND_URL`
- `DATABASE_URL`
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `ACCESS_TOKEN_TTL`
- `REFRESH_TOKEN_TTL`
- `ACCESS_TOKEN_COOKIE_NAME`
- `REFRESH_TOKEN_COOKIE_NAME`
- `BCRYPT_SALT_ROUNDS`
- `UPLOADS_ROOT`
- `SEED_ADMIN_FULL_NAME`
- `SEED_ADMIN_EMAIL`
- `SEED_ADMIN_PASSWORD`

Detailed explanations are in [docs/setup-notes.md](./docs/setup-notes.md).

## Beginner Quick Start
1. Install dependencies from the root:
   `npm install`
2. Copy env files:
   `frontend/.env.example` -> `frontend/.env.local`
   `backend/.env.example` -> `backend/.env`
3. Create the PostgreSQL database:
   `mu_cse_transparency`
4. Generate Prisma client:
   `npm run db:generate`
5. Apply the migration:
   `npm run db:migrate`
6. Seed base roles and the system admin:
   `npm run prisma:seed --workspace backend`
7. Seed safe demo runtime data:
   `npm run seed:demo:runtime --workspace backend`
8. Start the backend:
   `npm run dev:backend`
9. Start the frontend in a second terminal:
   `npm run dev:frontend`
10. Optional runtime verification:
   `npm run verify:demo:runtime --workspace backend`

## Exact Local Commands
### Install
```powershell
npm install
```

### Prisma
```powershell
npm run db:generate
npm run db:migrate
npm run prisma:seed --workspace backend
npm run seed:demo:runtime --workspace backend
```

### Run in development
```powershell
npm run dev:backend
npm run dev:frontend
```

### Build checks
```powershell
npm run build --workspace frontend
npm run build --workspace backend
```

### Runtime verification
```powershell
npm run verify:demo:runtime --workspace backend
```

## Local URLs
- Frontend: `http://localhost:3000`
- Backend: `http://localhost:4000`
- Backend health: `http://localhost:4000/health`
- Backend public events API: `http://localhost:4000/api/events`
- Backend public summaries API: `http://localhost:4000/api/public/financial-summaries`

## Frontend Route Map
### Public
- `/`
- `/events`
- `/events/[eventLookup]`
- `/financial-summaries`
- `/financial-summaries/[eventLookup]`
- `/privacy`

### Student
- `/events/[eventLookup]/register`
- `/registrations/[registrationId]`
- `/registrations/[registrationId]/payment-proof`
- `/complaints/new`
- `/complaints`

### Internal
- `/dashboard`
- `/dashboard/events`
- `/dashboard/users`
- `/dashboard/my-events`
- `/dashboard/events/[slug]`
- `/dashboard/events/[slug]/payments`
- `/dashboard/events/[slug]/income-records`
- `/dashboard/events/[slug]/budgets`
- `/dashboard/events/[slug]/budget-requests`
- `/dashboard/events/[slug]/funding-requests`
- `/dashboard/events/[slug]/expense-requests`
- `/dashboard/events/[slug]/expense-records`
- `/dashboard/events/[slug]/approvals`
- `/dashboard/events/[slug]/complaints`
- `/dashboard/events/[slug]/reconciliation`
- `/dashboard/events/[slug]/publications`
- `/dashboard/payments`
- `/dashboard/income-records`
- `/dashboard/budgets`
- `/dashboard/budget-requests`
- `/dashboard/expense-requests`
- `/dashboard/expense-records`
- `/dashboard/approvals`
- `/dashboard/complaints`
- `/dashboard/reconciliation`
- `/dashboard/publications`
- `/dashboard/audit`
- `/dashboard/controls`

## Roles
- `SYSTEM_ADMIN`
- `EVENT_ADMIN`
- `FINANCIAL_CONTROLLER`
- `ORGANIZATIONAL_APPROVER`
- `EVENT_MANAGEMENT_USER`
- `GENERAL_STUDENT`
- `COMPLAINT_REVIEW_AUTHORITY`

`SYSTEM_ADMIN` is global. All other internal operational roles are assigned per event through
`EventTeamMember`; they do not grant access to any event without an active assignment. Event team
members sign in from their event's public page, while the global `/dashboard` login is reserved for
the System Admin.

## Demo Credentials
### Demo accounts seeded by `seed-demo-runtime-data.ts`
New local demo accounts use the private `SEED_DEMO_PASSWORD` supplied by the operator. There is no built-in password. Demo creation requires `ENABLE_LOCAL_DEMO_SEED=true`, development/test mode and a loopback database. Existing accounts are preserved; change old credentials through the normal recovery/account process.

- Event manager: `demo.event.manager@example.com`
- Event admin: `demo.event.admin@example.com`
- Finance controller: `demo.finance@example.com`
- Organizational approver: `demo.approver@example.com`
- Student: `demo.active.student@example.com`
- Student: `demo.verified.student@example.com`
- Student: `demo.verified.student.two@example.com`

### System admin
The system admin is created from `backend/.env`:
- Email: `SEED_ADMIN_EMAIL`
- Password: `SEED_ADMIN_PASSWORD`

Use the credentials configured in your local environment.

## Public Summary Logic
- A public summary can only be published after reconciliation is `FINALIZED`.
- The related event must be `COMPLETED` or `CLOSED`.
- Publishing is an explicit protected action by an authorized internal role.
- Public pages expose summary-only data, not raw evidence.
- The public list and detail pages resolve to the latest published snapshot per event.
- Older published snapshots remain available only as protected internal history.

## Demo Data Notes
The runtime demo generator creates a new local dataset and refuses to overwrite an existing one. Do not enable the base seed's demo team and then run a second generator using the same identities. For runtime demo data, seed only the initial admin/role catalog first with demo opt-in disabled; then opt in to the runtime generator. It prepares:
- 2 public events
- at least 1 active registration flow
- pending and verified payment proofs
- manual income records
- budgets and request history
- settled expense record
- finalized reconciliation
- published public summary
- complaint history and routing

## Known Limitations
- Uploaded files live on the server's own disk (backed up, encrypted, off the server), not in cloud object storage.
- No live payment gateway is implemented in V1.
- The production setup targets one server. Running several backend servers at once is not supported.
- Public summary history is intentionally internal; public pages show only the latest published version per event.
- The dedicated `COMPLAINT_REVIEW_AUTHORITY` role exists in the system, but the default demo seed does not create a separate standalone complaint-review demo account.
- Besides password reset links, the site sends only optional payment and registration emails (`EMAIL_NOTIFICATIONS`). They are sent once: a server restart or a mail failure loses that message.
- Returning money for a cancelled place is handled by the event team outside the site.

## Checks
Everything below also runs automatically on GitHub for every pull request.

| What | Command | Needs |
| --- | --- | --- |
| Backend suites on throwaway databases | `bash scripts/production/verify-backend-suites.sh` | Docker |
| Every browser test, against production builds | `node scripts/verify-browser.mjs` in a clean checkout | Docker, Microsoft Edge |
| Database permissions, backup and restore | `bash scripts/production/verify-db-roles.sh`, `bash scripts/production/verify-backup-restore.sh` | Docker, age, rclone |
| The complete production stack | `sh scripts/production/smoke-local.sh` | Docker, age, rclone |
| Known vulnerabilities in the live app | `node scripts/audit-production.mjs` | network |

On Windows, run the `bash` and `sh` commands inside WSL. None of them touch your own database or `.env` files.

## Going Live
Follow `docs/production/server-setup.md` for the first installation and `bash infra/production/update.sh` for every later update. Backups are covered in `docs/production/restore-runbook.md` and alerts in `docs/production/alerts.md`.

## Teacher Demo Flow
1. Open `/` and explain the public-safe vs protected boundary.
2. Open `/events` and then an event detail page.
3. Show student registration and student-owned registration status.
4. Show payment proof submission state handling.
5. Show complaint submission and my complaints.
6. Sign in as finance and open payment verification plus income records.
7. Sign in as event manager and open budget/expense request pages.
8. Sign in as approver and open approvals plus complaint review.
9. Show reconciliation and publication controls.
10. Return to `/financial-summaries` and open the public summary.
11. Sign in as admin and open `/dashboard/audit`.

## Documentation Map
- [docs/TASK_LIST.md](./docs/TASK_LIST.md) (current plan, in Bengali)
- [docs/production/server-setup.md](./docs/production/server-setup.md)
- [docs/handoff-summary.md](./docs/handoff-summary.md)
- [docs/setup-notes.md](./docs/setup-notes.md)
- [docs/demo-guide.md](./docs/demo-guide.md)
- [docs/architecture-decisions.md](./docs/architecture-decisions.md)
- [docs/architecture-overview.md](./docs/architecture-overview.md)
- [docs/git-workflow.md](./docs/git-workflow.md)
- [docs/implementation-placeholders.md](./docs/implementation-placeholders.md)

Detailed audit findings, permissions, migration notes, and verification evidence are in
[`docs/event-role-architecture-audit.md`](docs/event-role-architecture-audit.md). Current repository
memory is maintained in [`docs/PROJECT_STATE.md`](docs/PROJECT_STATE.md).
