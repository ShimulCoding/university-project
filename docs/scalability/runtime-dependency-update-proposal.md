# Runtime dependency security update proposal

Prepared 2026-10-27 on `perf/world-class-scalability` after `845c95e` (Shimul; next contributor Nayem). The owner explicitly approved the documented Zod migration and isolated verification on 2026-10-27 after this proposal was presented. The compatible patches and approved parser migration are now applied locally; final application/artifact acceptance remains open. This document retains the original reasoning and bounded evidence; it does not replace the failed original audit/build gates. No owner dotenv, MFA material, application bootstrap, generated Prisma module or original database was accessed by this research.

2026-11-01 continuation: Next0a42964, compressed parser47dc8c5, upload parserb8f1263, mailf949beb and IP703960e are separate pushed concerns. The approved minimal Zod candidate6f541449 now audits production0/full16moderate(development minimatch), with statuses0/1retained. Matching indexed sources pass constructor106, contained build488inputs/168outputs,24backend suites, strict572/0,76-schema/450-pair corpus and six verifier assertion mutations. Fresh12frontend gates and actual Edge CSP15/workspaces1135/MFA74/reset91 pass. Runtime graph, test-only original-parser alias, compiled-output admission and frontend build have distinct provenance; read [validation review](validation-parser-security-review.md). Native final artifact, real integrations, shared outages and capacity remain open. Research snapshots below are historical; current verifier provenance records exact environment/enum sources too.

## Research failure and priority (2026-10-27)

The retained backend-native `production-diagnostic.json` records **3 high / 2 moderate** vulnerable package entries. The fresh whole-project production report additionally records **1 critical Next entry**, with two critical advisories and a high advisory inside that entry. Package counts and advisory counts are different. The earlier production-zero audit in project memory is historical and cannot accept today's artifact. Development advisory failures remain separately visible.

1. Patch Next first: `16.4.0` to exact `16.4.1`, matching `eslint-config-next@16.4.1` and Next's platform packages; require `sharp >=0.35.5` in the resulting artifact. The upstream [image RCE](https://github.com/advisories/GHSA-2464-fhr4-w9xw), [typed-array cache RCE](https://github.com/advisories/GHSA-673q-mjm6-r5xr), and [Server Action DoS](https://github.com/advisories/GHSA-p3m5-59mp-jv5r) all identify `16.4.1` as the first secure 16.x release. Absence of a particular optional feature does not waive the failed artifact gate.
2. Apply the compatible backend patches below without changing authorization or request limits. Refresh each resulting transitive dependency/integrity rather than manually editing lockfile bytes.
3. Migrate the application's actual Zod parser under the owner's subsequent explicit approval for the concrete API-validation differences below. The production artifact remains blocked until the new complete graph and actual application pass their required gates; passing the bounded fixtures cannot close this.

At the2026-10-27 research snapshot, official registry latest labels were Next `16.4.3`, Nodemailer `10.2.1`, ip-address `10.7.5`, React/DOM `19.3.1`, and Zod `4.6.7`. These are historical labels, not current release recommendations. Latest tags alone are not reasons for broader updates. The [Next 16.4.3 release](https://github.com/vercel/next.js/releases/tag/v16.4.3) contains additional proxy/bootstrap/font fixes needing their own compatibility assessment. The [React 19.3.1 release](https://github.com/react/react/releases/tag/v19.3.1) changes the RSC transport protocol. Next `16.4.1` accepts the installed matching React/DOM `19.3.0` pair (`^19.0.0` peers); that research feed listed no standalone advisory for the pair. Keep them matched for this minimum patch; investigate Next's bundled RSC runtime as part of its exact artifact.

## Exact proposed versions and dependency paths

All versions below were checked against the official npm registry on 2026-10-27. Sources are the linked version documents, not unverified latest tags. Public metadata and signatures/attestation descriptors are retained in ignored `.cache/scalability/runtime-deps-20261027/official-registry.json`. The metadata's integrity values are recorded below. Only the two Zod tarballs were downloaded and byte-verified for this research; final installs must verify every artifact and retain actual notices.

| Dependency path | Installed at research start | Exact minimum proposal | License / Node | Scope |
| --- | --- | --- | --- | --- |
| frontend → next | 16.4.0 | [16.4.1](https://registry.npmjs.org/next/16.4.1) | MIT / >=20.9 | Patch framework and matching `@next/env` / platform SWC artifacts; retain installed Sharp0.35.5 while raising Next's declared minimum |
| next → sharp | inspect every platform artifact | [0.35.5](https://registry.npmjs.org/sharp/0.35.5) minimum | Apache-2.0 / >=20.9 | Preserve vendored libvips/platform licenses; native Linux verification required |
| backend → express → body-parser | Express 5.3.0 → 2.3.0 | [2.4.0](https://registry.npmjs.org/body-parser/2.4.0) | MIT / >=18 | Express's existing `^2.3.0` permits this; retain Express 5.3.0 |
| backend → multer | 2.4.0 | [2.5.0](https://registry.npmjs.org/multer/2.5.0) | MIT / >=10.16 | Existing `^2.2.0` permits this; completed minimal patch preserves that range and updates its lock record |
| backend → nodemailer | 10.1.0 | [10.1.4](https://registry.npmjs.org/nodemailer/10.1.4) | MIT-0 / >=20 | Existing `^10.1.0` permits this; completed minimal patch preserves the range/application SMTP policy |
| backend → express-rate-limit → ip-address | 8.7.1 → 10.7.3 | [10.7.4](https://registry.npmjs.org/ip-address/10.7.4) | MIT / >=12 | Existing `^10.2.0` permits this; retain ERL 8.7.1 and IPv6/identity configuration |
| backend → zod | 3.25.76, root export is v3 | [4.6.7](https://registry.npmjs.org/zod/4.6.7), owner approved and applied | MIT | Deliberate major migration of actual root parser; no `zod/v3` escape |

`body-parser@2.4.0` itself updates `qs ^6.16.1`, `iconv-lite ^0.7.3`, and `content-type ^2.1.0`; those required changes must appear in the reviewed graph. Its [release](https://github.com/expressjs/body-parser/releases/tag/v2.4.0) also adds zstd support, so verify malformed/compressed input and size limits on the supported Node runtime. Do not claim this is a one-line dependency-only behavior change. Multer's [release](https://github.com/expressjs/multer/releases/tag/v2.5.0) also corrects the exact field-size boundary and failed-upload cleanup; preserve configured file/field/part limits and test both exact/over-limit requests.

| Version | Registry sha512 integrity |
| --- | --- |
| next@16.4.1 | `sha512-uc657V62E34fOI6W5NtG9IzwsPcms0Z60grz2MJGtglgD+pTFnNt4Yw2PzaU622tfX4vhrDgLZzicE2YlhI20Q==` |
| sharp@0.35.5 | `sha512-Ywn4OnzGukp7CDMrp08RQ50YKmuwG47brZgIVPTvBaaAfQlRlygrRqSrxdCiL9M+LlzLBiJ68IR1QqvzHyjC7g==` |
| body-parser@2.4.0 | `sha512-Ifk1KcLrxaGt1occQagQNFNNOqRt1LFuehEnHHzB8Z6cRgIxRU1TBaiIsUiCdA+gy5PL7Y1IX31DNKkRmxtXjQ==` |
| multer@2.5.0 | `sha512-BsqOzYGVq49JcW2IzoSAxeKYRevb+dGGPPWleOR8Lrlk4igwxu1/9pwSXlByhCb7MVZDrNJFC0IBP5/O5nLYRw==` |
| nodemailer@10.1.4 | `sha512-EsMnOR2oRv4LGnWvHgcVYkkQ4O2j8KO4WTw6l+PHR4sOXo8SAgIraxtEnGDmotjbhv0hDsu3IuDIFZm8iXwO4A==` |
| ip-address@10.7.4 | `sha512-DWBMKyeM25D70nrIiTkgQth59/G+naKOTep6huF9j+GmeK3DMD60Zvxg5d5qQnz+38AHgou6ean2LECX+lrKDg==` |
| zod@4.6.7 | `sha512-g8W2D2kU6a8untc053fX1uVBKzM7yqAxW/3zwk83+6RyF2+SKOuV+c0wBDhUwzV1PaGapmZH+rmcUzPf+3CGwg==` |

The official npm bulk feed was queried with both installed and proposed versions; its exact response is `candidate-bulk-feed.json` beside the metadata. Each listed candidate is outside every returned vulnerable range. This is a targeted current-feed check, not a clean full-graph npm audit or native-image acceptance. Retain the failed original reports; no `npm audit fix --force`, advisory suppression, dependency-policy relaxation or unrelated major update is proposed.

## Reachability and controls to preserve

- `backend/src/app.ts:38-39` accepts JSON and urlencoded bodies; [body-parser's compressed trailing-byte crash](https://github.com/advisories/GHSA-27r3-jxmh-p828) matters before controller validation/authentication. Preserve the JSON 2mb limit, malformed JSON response, admission/drain ordering and parser errors.
- The three Multer memory-storage configurations are `payments/routes/payments.routes.ts:24`, `complaints/routes/complaints.routes.ts:25`, and `requests/routes/requests.routes.ts:31` under `backend/src/modules/`. No application `fileFilter` is configured in these current files. The [new advisory](https://github.com/advisories/GHSA-q7qp-rjg7-q26m) requires a pending asynchronous filter after teardown; that condition is not established here, but the vulnerable package still fails the artifact gate. Preserve preflight, ownership, scanner enforcement, request-work tracking and failed-file cleanup.
- `backend/src/config/mailer.ts:26` sends recovery email; the [nested-comment](https://github.com/advisories/GHSA-8c8m-p3m8-cjg8), [group-delimiter](https://github.com/advisories/GHSA-m943-m63m-w62w), and [quoted-local-part](https://github.com/advisories/GHSA-85x2-q946-cp5h) parser advisories all patch in 10.1.4. Existing host/from checks and Zod email validation reduce inputs but do not establish immunity. Preserve TLS verification, STARTTLS requirement, file/URL access denial, timeouts, recipient binding and recovery privacy. No real SMTP request is part of this proposal.
- `express-rate-limit@8.7.1` uses `ip-address ^10.2.0`. [10.7.4](https://github.com/advisories/GHSA-rxp7-6hxx-x8q5) fixes quadratic zone parsing before its length fence. Preserve default IP validation, IPv6 /56 grouping, trusted-proxy-hop checks and all quota identities. A stricter application IP policy is not proposed.
- [Zod's collection advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) affects `<4.6.6`; the proposed tested release is 4.6.7. `budgets.validation.ts:32` caps items at 100 and `users.validation.ts:27` caps roles at 2, but v3 still traverses their children before rejection. `events.validation.ts:83` has only `.min(4)` and no maximum. Do not assert that all arrays are bounded or that middleware body limits remove this defect. No new event-team maximum is included: choosing one would change accepted operational input and needs separate review.

## Zod migration: concrete approval scope

The owner has explicitly approved changing the parser used by login, registration, password reset, MFA enrollment/grants, roles and event-team input within this documented scope. [The maintainer migration guide](https://zod.dev/v4/changelog) describes changed integer safety, error issue formats/messages, default short-circuiting, coercion input types and deprecated format/enum APIs. Keep root `import { z } from "zod"` on actual v4. Do not install v4 while importing its bundled v3 parser to make npm audit appear clear.

Approved minimal implementation:

1. Pin `zod@4.6.7` and replace removed `AnyZodObject` in `backend/src/middlewares/validate-request.ts:2,21` with a public v4 `ZodType` contract for an object containing optional `body`, `params`, and `query`. Keep the same three parsed replacements and the Express query-property descriptor. Do not bypass parse or widen accepted role types.
2. Preserve `backend/src/middlewares/error-handler.ts:15-19` HTTP 400 and **`{message:"Validation failed.", issues:{formErrors,fieldErrors}}`**. `.flatten()` remains callable in v4, although deprecated. Do not substitute `treeifyError`, expose raw issue inputs, or change the envelope. Generic English strings inside the arrays change to v4's wording; current explicit schema messages remain. If exact old text must be retained, implement/test an explicit compatibility error map before migration rather than silently promising identical messages.
3. Preserve all current email trimming, password byte limits, IDs, literal consent, enum/refinement checks, stripping of unknown keys, pagination preprocessing, money precision/range, optional date/capacity coercions and quotas. Retain `.nativeEnum()`, `.email()`, `.cuid()` and `.superRefine()` where supported; replacing every deprecated API is unnecessary churn.
4. Accept the security fix's early rejection of oversized constrained collections, including fewer child-derived error details on those invalid requests. Accept v4's safe-integer restriction: a synthetic `PORT=9007199254740992` currently passes the schema and is rejected by v4. It cannot represent a useful network port; no valid fixture changed acceptance. Leave defaults as their currently validated constants; verify every default/coercion before accepting runtime configuration.

Authorization/session/MFA policy remains the existing implementation: no role grants, session creation/rotation logic, MFA lifetime/recovery/encryption changes, cookie/origin changes or altered event ownership is authorized by this parser migration. A newly discovered difference affecting those policies must stop the migration for review.

### Complete source impact inventory

All paths below are under `backend/src/`; line numbers refer to the public source read at proposal preparation. Every HTTP validator uses this parser, even when no textual schema edit is necessary.

| File and lines | Compatibility obligation |
| --- | --- |
| `middlewares/validate-request.ts:2,21-36` | Removed type; preserve parse result replacement and propagation |
| `middlewares/error-handler.ts:4,15-19` | v4 `instanceof`, 400, flattened envelope and no input disclosure |
| `config/env.ts:9-63` | Defaults/coercions, safe integers, custom shared-key/scanner checks; test extracted schema only, never import owner loader |
| `utils/password-validation.ts:4-7` | 8–72 characters and at most 72 UTF-8 bytes |
| `utils/pagination-validation.ts:3-17` | Blank/null preprocessing; positive int <=1,000,000 |
| `utils/money-validation.ts:4-9` | Numeric/string preprocessing, two decimal places, positive Decimal(12,2) range |
| `utils/local-seed-policy.ts:36-37` | Synthetic seed-name/email validation only; never execute an actual seed |
| `modules/auth/validations/auth.validation.ts:4-72` | All 11 exported schemas: bootstrap, registration, student/internal/event login, forgot/reset, email update, MFA verify/enroll/grant; email and password fields, token bounds and literal `true` consent |
| `modules/events/validations/events.validation.ts:7-113` | Date/capacity preprocessing, native enum refinement, role exclusions, required team minimum, partial update and nonempty-body check |
| `modules/users/validations/users.validation.ts:8-53` | Global-only roles, max2 roles, student ID requirement, account status and profile nonempty refinement |
| `modules/roles/validations/roles.validation.ts:7-40` | Native enums and global-role refinement, assignment IDs/queries |
| `modules/budgets/validations/budgets.validation.ts:8-71` | Boolean preprocessing, bounded item array, money, native state enum |
| `modules/requests/validations/requests.validation.ts:8-135` | Date/boolean preprocessing, money and enum-backed states |
| `modules/payments/validations/payments.validation.ts:7-87` | Date preprocessing, bounded proof fields, rejection remark refinement, monetary/source inputs |
| `modules/approvals/validations/approvals.validation.ts:6-32` | Entity/decision enums, comment required on nonapproval |
| `modules/complaints/validations/complaints.validation.ts:14-82` | Routing enum allowlist, state/ID/search and note constraints |
| `modules/audit/validations/audit.validation.ts:5-25` | Audit query/count numeric preprocessing, CUID filters |
| `modules/documents/validations/documents.validation.ts:3-7` | Protected-document identifier validation; service authorization stays authoritative |
| `modules/public/validations/public.validation.ts:5-30` | latestOnly transform, pagination and lookup/publication IDs |
| `modules/reconciliation/validations/reconciliation.validation.ts:6-26` | State enum and reconciliation/event IDs |
| `modules/registrations/validations/registrations.validation.ts:5-33` | Student/event IDs, query paging and phone constraints |

### Measured isolated compatibility preparation

Commands executed from the repository root:

```powershell
node .cache/scalability/runtime-deps-20261027/research.mjs
tar.exe -xzf .cache/scalability/runtime-deps-20261027/zod-3.25.76.tgz -C .cache/scalability/runtime-deps-20261027/zod-3.25.76
tar.exe -xzf .cache/scalability/runtime-deps-20261027/zod-4.6.7.tgz -C .cache/scalability/runtime-deps-20261027/zod-4.6.7
node .cache/scalability/runtime-deps-20261027/compat.cjs
node .cache/scalability/runtime-deps-20261027/check-feed.mjs
node .cache/scalability/runtime-deps-20261027/types.cjs
```

The experiment copies only enumerated public validation/helper text, parses Prisma enums **as data** from the public schema, and evaluates transpiled schema text using an explicit VM import allowlist. It never imports Prisma, app/server/env loaders, reads process settings as application configuration, connects to a database, or touches root packages/node_modules. The VM is a fixture mechanism, not an OS sandbox. Registry tarball sha512 checks passed for both Zod releases. Initial research-script URL decoding/child-process extraction failures were corrected with ordinary direct tar extraction; those attempts did not mutate root dependencies. Early auto-generated positives that were invalid under both versions were corrected into valid fixtures before final reporting.

Final `compatibility.json` records **76 schemas** (75 HTTP exports including aliases plus the extracted raw env schema), **450 HTTP pairs** (six fixtures per export: valid, missing, null, unknown top field, empty body, invalid pagination), **11 email pairs**, **7 synthetic environment pairs**, and **14 explicit password/MFA/global-role/event-role controls**. All 75 generated HTTP positives pass both versions. The 450 HTTP pairs and email corpus show identical acceptance and successful parsed data; this is bounded sample evidence, not exhaustive equivalence. All 14 explicit controls preserve their expected accept/deny result. The environment unsafe-integer difference above is real and retained.

`type-compatibility.json` separately checks the copied public HTTP validators/helpers and request middleware against actual 4.6.7 declarations, with synthetic enum declarations, a minimal Express type seam, and the existing global-role predicate signature. The unchanged middleware produces the expected TS2724 at its removed import. Replacing only that import/type with `ZodType<{body?:unknown;params?:unknown;query?:unknown}>` produces **zero fixture diagnostics**. The initial hand-written Node globals conflicted with the actual public Node declarations; removing that unnecessary fixture seam resolves the collision. This is a type feasibility experiment, not a full application/type-verifier/build pass; real Express/Prisma/app contracts remain required in the guarded application workspace.

| Bounded synthetic example | Zod 3.25.76 | Zod 4.6.7 |
| --- | --- | --- |
| Array `.max(2)` with 1,001 short valid children and a child-refinement counter | Rejects after 1,001 child calls | Rejects before child calls (0) |
| Invalid email and short password, nested under body | HTTP-style envelope has `formErrors:[]`, `fieldErrors.body` array | Same envelope and field grouping; standard English messages differ |
| Password 72 ASCII bytes / 73 bytes | Accept / reject | Accept / reject |
| Bengali password 72 UTF-8 bytes / 75 bytes | Accept / reject | Accept / reject |
| MFA grant false/missing identity consent; malformed enrollment grant; oversized verification code | Reject | Reject |
| Event role in global account assignment; student missing ID; three roles; System Admin in operational team | Reject | Reject |

The collection experiment is deliberately small; no memory-exhaustion attack or large payload is needed to prove traversal behavior. The exact canonical error example changes `Invalid email` to `Invalid email address` and `String must contain at least 8 character(s)` to `Too small: expected string to have >=8 characters`. These are local synthetic outputs, not quoted external documentation.

## Acceptance gates after approval and implementation

Preserve each failed artifact/audit report, then refresh a new public-source/materialized-dependency workspace and prove its constructor/environment boundary **after** the package graph changes. Old workspace dependency hashes cannot certify new packages. Run strict product/verifier/seed types and contained builds, all serialized backend suites including project-audit/event-scope/event-workspaces/security-login/email/mail-transport/MFA/session-boundary/financial-replay/uploads/action-limits/scanner/document-audit. Add bounded regressions for compressed/trailing-body rejection without process exit, multipart teardown and exact field limit, recipient parsing without delivery, and malformed IPv6 without altering trusted proxy semantics. Run all required frontend client/PDF/UI/security-policy/origin/framework-logging/reset/browser checks and actual isolated MFA/event-workspace/browser flows, preserving cookie/exact-origin/CSP nonce/no-store assertions. No actual SMTP delivery is claimed by parser fixtures.

Require registry-enabled full and production npm audits with exact statuses retained, source/secret scanning, final native Linux production install/start/health/shutdown, package/license/integrity proof, real scanner and current image/layer checks. Full development findings remain visible under the existing approved isolation policy; a runtime advisory cannot be moved into that exception. Any failed gate stays failed. Update inventory/state/log/handoff only with actual results, one completed concern per correctly alternating contributor commit on the perf branch.

Rollback restores only the particular concern's reviewed public manifest/lock/source and its owned verification artifacts; retain all before/after reports. Recreate/prove the prior isolated workspace if needed. Restoring vulnerable dependencies is a development rollback, not production acceptance: keep the native-image/release gate blocked. No owner runtime/configuration/data/MFA/key or database rollback is part of this work.
