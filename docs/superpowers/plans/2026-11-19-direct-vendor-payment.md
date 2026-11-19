# Direct Vendor Payment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Organizers stop holding event money: finance pays approved vendors directly, cash is a capped named exception, and an event cannot close while money is unexplained.

**Architecture:** A new backend module, `backend/src/modules/direct-payments/`, owns vendors, invoices, payments, cash advances and close blockers. `ExpenseRecord` stays the single spending ledger that reconciliation reads. Every rule applies only to events with `directPaymentRequired = true`, so existing events behave exactly as they do today.

**Tech Stack:** Express, Prisma, PostgreSQL 16, Zod, Next.js 16 App Router, Tailwind 3, `node:test` run through `tsx`.

**Spec:** `docs/superpowers/specs/2026-11-19-direct-vendor-payment-design.md`

## Global Constraints

- Work only in `E:\4.1\WEB +PROJECT\University-project-direct-payments` on branch `feature/direct-vendor-payments`. Never touch the main checkout, never push, never merge.
- Never read any `.env` file. Run database-backed commands against the disposable database only:
  `export DP_VERIFY_DIR=/c/Users/Lenovo/AppData/Local/Temp/claude/c09a1e27a30e022b/fc286e02-ae73-4dfd-8188-a5cbd3a3fd35/scratchpad/dp-verify; . "$DP_VERIFY_DIR/env.sh"` (PostgreSQL on `127.0.0.1:54329`, database `direct_payments_verify`).
- Policy values, verbatim: three quotations at or above ৳10,000; largest single advance ৳5,000; total advances per event ৳20,000; receipts sampled 20%, rounded up, at least one.
- Authorization comes only from active `EventTeamMember` assignments, enforced in the backend for lists, direct IDs, documents and mutations. System Admins gain no operational power in this module.
- Every mutation runs in `governanceTransaction` or `financialTransaction` and writes its `auditService.record` in the same transaction.
- Money is `Prisma.Decimal` or a 2-decimal string, never a JavaScript number. Reuse `moneyField` from `backend/src/utils/money-validation.ts`.
- Calendar-date comparisons use the Asia/Dhaka date.
- Public output never contains payout accounts, transaction references, phone numbers or custodian names.
- Payout account numbers are returned only to the Finance Controller and Organizational Approver of an event linked to that vendor.
- Events with `directPaymentRequired = false` keep today's behaviour and published figures.
- Commit once per task. Check `git log -1 --format=%an`, then use the other contributor: `Shimul: Added/Fixed/Removed ...` with `--author="Shimul <shimulc17@gmail.com>"`, or `Nayem: Added/Fixed/Removed ...` with `--author="Nayem <nayem692003@gmail.com>"`. End each message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A receipt or payment dated today in Dhaka between 00:00 and 06:00 local time is accepted, not refused as a future date.
2. A payment retried with the same `Idempotency-Key` after a lost response returns the original payment and does not count twice against the limit.
3. A refused payment or receipt leaves no uploaded file behind in storage.
4. References and phone numbers typed differently (`trx 12 ab` and `TRX12AB`, `+8801711000000` and `01711000000`) are treated as the same value.
5. A summary published before this feature, with no vendor fields, still renders on the public page.

---

## File Structure

```
backend/prisma/schema.prisma                                   models and enums
backend/prisma/migrations/20261119120000_direct_vendor_payments/migration.sql
backend/src/config/finance-policy.ts                           policy values
backend/src/modules/direct-payments/
  direct-payment-rules.ts      pure rules, no database
  direct-payments.access.ts    role checks shared by the services
  direct-payments.mappers.ts   response shapes, including masking
  direct-payments.validation.ts
  direct-payments.controller.ts
  direct-payments.routes.ts
  close-blockers.ts            getDirectPaymentCloseBlockers
  services/vendors.service.ts
  services/expense-routes.service.ts   route, vendor, quotations, close-out
  services/payments.service.ts
  services/cash-advances.service.ts
  index.ts
backend/scripts/direct-payments/
  fixtures.ts  rules.test.ts  vendors.test.ts  requests.test.ts
  payments.test.ts  cash-advances.test.ts  closing.test.ts  public.test.ts
frontend/src/lib/api/direct-payments.ts
frontend/src/components/internal/direct-payments/   forms and panels
frontend/src/app/dashboard/events/[slug]/vendors/page.tsx
frontend/src/app/dashboard/events/[slug]/cash-advances/page.tsx
```

## API contract

All routes are mounted at `/api/direct-payments` and require authentication. Multipart routes use the existing `uploadRateLimiter`, `uploadAdmission` and `uploadRules.SUPPORTING_DOCUMENT` pattern from `requests.routes.ts`.

| Method and path | Actor | Body |
|---|---|---|
| `GET /events/:eventId/vendors` | any active team role on the event | |
| `POST /events/:eventId/vendors` | Event Admin, Event Manager, Finance Controller | `legalName, contactPhone, payoutMethod, payoutAccountNumber, payoutAccountName, bankName?, bankBranch?` |
| `POST /event-vendors/:eventVendorId/check` | Finance Controller | `outcome: CONFIRMED or REJECTED, note` |
| `POST /event-vendors/:eventVendorId/decision` | Organizational Approver | `decision: APPROVED or REJECTED, note?` |
| `PATCH /expense-requests/:id/route` | requester | `route, eventVendorId?, lowestQuoteJustification?` |
| `POST /expense-requests/:id/quotations` | requester | multipart `document`, `supplierName, amount, selected` |
| `DELETE /quotations/:quotationId` | requester | |
| `POST /expense-requests/:id/close-out` | Finance Controller | `reason` |
| `POST /payments` | Finance Controller, `Idempotency-Key` required | multipart `invoiceDocument?, paymentProof`, `expenseRequestId, invoiceNumber, invoiceDate, invoiceTotal, amount, paymentMethod, transactionReference, paidAt, description` |
| `POST /payments/:expenseRecordId/confirm` | Organizational Approver | |
| `POST /payments/:expenseRecordId/reject` | Organizational Approver | `reason` |
| `GET /events/:eventId/cash-advances` | team roles | |
| `POST /cash-advances` | Finance Controller | `expenseRequestId, custodianId, issueReference` |
| `GET /cash-advances/:id` | Finance Controller, Approver, custodian | |
| `POST /cash-advances/:id/lines` | custodian | multipart `receipt`, `description, merchantName, merchantPhone, receiptNumber?, receiptDate, amount` |
| `DELETE /cash-advance-lines/:lineId` | custodian | |
| `POST /cash-advances/:id/submit` | custodian | |
| `POST /cash-advance-lines/:lineId/check` | Finance Controller | `outcome: CONFIRMED, NOT_CONFIRMED or UNREACHABLE, note?` |
| `POST /cash-advances/:id/return` | Finance Controller | `returnedAmount, returnReference` |
| `POST /cash-advances/:id/send-back` | Organizational Approver | `note` |
| `POST /cash-advances/:id/settle` | Organizational Approver | `lineDecisions: [{ lineId, accepted, note? }]` |

---

### Task 1: Policy values and pure rules

**Files:**
- Create: `backend/src/config/finance-policy.ts`, `backend/src/modules/direct-payments/direct-payment-rules.ts`
- Test: `backend/scripts/direct-payments/rules.test.ts`
- Modify: `backend/package.json`

**Interfaces:**
- Produces, from `finance-policy.ts`: `financePolicy = { threeQuoteThreshold: "10000.00", maxCashAdvance: "5000.00", maxEventCashAdvances: "20000.00", receiptSamplePercent: 20 } as const`
- Produces, from `direct-payment-rules.ts`:
  - `normalizeReference(value: string): string` removes all whitespace and uppercases.
  - `normalizeName(value: string): string` trims, collapses inner whitespace, lowercases.
  - `normalizePhone(value: string): string` keeps digits and drops a leading `88` from 13-digit Bangladeshi numbers.
  - `dhakaDate(value: Date): string` returns `YYYY-MM-DD` in Asia/Dhaka.
  - `receiptSampleSize(lineCount: number): number`
  - `pickReceiptSample(ids: string[], randomInt?: (max: number) => number): string[]` uses `crypto.randomInt` by default, Fisher-Yates.
  - `requiresThreeQuotes(input: { priorVendorCategoryTotal: Prisma.Decimal.Value; amount: Prisma.Decimal.Value }): boolean`
  - `fitsWithinLimit(limit: Prisma.Decimal.Value, amounts: Prisma.Decimal.Value[]): boolean`
  - `isAdvanceBalanced(input: { issued: Prisma.Decimal.Value; acceptedTotal: Prisma.Decimal.Value; returned: Prisma.Decimal.Value }): boolean`
  - `type CloseBlockerCode = "PAYMENT_AWAITING_CONFIRMATION" | "CASH_ADVANCE_OPEN" | "EXPENSE_REQUEST_AWAITING_DECISION" | "APPROVED_REQUEST_UNRESOLVED"`
  - `type CloseBlocker = { code: CloseBlockerCode; count: number; message: string }`
  - `buildCloseBlockers(counts: Record<CloseBlockerCode, number>): CloseBlocker[]` returns only non-zero entries, in the order above.

- [ ] **Step 1: Write the failing tests** in `rules.test.ts` with `node:test` and `node:assert/strict`:

```ts
test("references ignore case and spacing", () => assert.equal(normalizeReference(" trx 12 ab "), "TRX12AB"));
test("local and international phone numbers match", () => assert.equal(normalizePhone("+880 1711-000000"), normalizePhone("01711000000")));
test("dhaka date rolls over at local midnight", () => assert.equal(dhakaDate(new Date("2026-11-18T18:30:00.000Z")), "2026-11-19"));
test("sample size rounds up with a minimum of one", () => { assert.equal(receiptSampleSize(0), 0); assert.equal(receiptSampleSize(1), 1); assert.equal(receiptSampleSize(5), 1); assert.equal(receiptSampleSize(6), 2); });
test("sample picks distinct ids", () => { const s = pickReceiptSample(["a","b","c","d","e","f"]); assert.equal(s.length, 2); assert.equal(new Set(s).size, 2); });
test("three quotes start exactly at the threshold", () => { assert.equal(requiresThreeQuotes({ priorVendorCategoryTotal: "0", amount: "9999.99" }), false); assert.equal(requiresThreeQuotes({ priorVendorCategoryTotal: "0", amount: "10000.00" }), true); });
test("split purchases count toward the threshold", () => assert.equal(requiresThreeQuotes({ priorVendorCategoryTotal: "6000.00", amount: "4000.00" }), true));
test("limit allows an exact fit and refuses one paisa over", () => { assert.equal(fitsWithinLimit("100.00", ["60.00","40.00"]), true); assert.equal(fitsWithinLimit("100.00", ["60.00","40.01"]), false); });
test("advance must balance to the paisa", () => { assert.equal(isAdvanceBalanced({ issued: "500.00", acceptedTotal: "450.00", returned: "50.00" }), true); assert.equal(isAdvanceBalanced({ issued: "500.00", acceptedTotal: "450.00", returned: "49.99" }), false); });
test("close blockers list only what is outstanding", () => assert.deepEqual(buildCloseBlockers({ PAYMENT_AWAITING_CONFIRMATION: 2, CASH_ADVANCE_OPEN: 0, EXPENSE_REQUEST_AWAITING_DECISION: 0, APPROVED_REQUEST_UNRESOLVED: 1 }).map((b) => b.code), ["PAYMENT_AWAITING_CONFIRMATION", "APPROVED_REQUEST_UNRESOLVED"]));
```

- [ ] **Step 2: Add the scripts and watch the tests fail**

Add to `backend/package.json`: `"verify:direct-payment-rules": "tsx --test scripts/direct-payments/rules.test.ts"` and `"verify:direct-payments": "tsx --test --test-concurrency=1 scripts/direct-payments/*.test.ts"`.

Run: `npm run -s verify:direct-payment-rules --workspace backend`
Expected: FAIL, the rules module cannot be found.

- [ ] **Step 3: Implement both files to the signatures above**

- [ ] **Step 4: Run the tests**

Run: `npm run -s verify:direct-payment-rules --workspace backend`
Expected: PASS, 10 tests.

- [ ] **Step 5: Commit**

---

### Task 2: Database changes and test fixtures

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/prisma/migrations/20261119120000_direct_vendor_payments/migration.sql`, `backend/scripts/direct-payments/fixtures.ts`
- Modify: fixtures in `backend/scripts/verify-event-workspaces.ts`, `verify-security-financial-replay.ts`, `verify-project-audit.ts`, and any other script whose created event exercises the old expense flow
- Test: `backend/scripts/direct-payments/schema.test.ts`

**Interfaces:**
- Produces these Prisma enums and models, with these exact names:

```prisma
enum VendorPayoutMethod { BANK_TRANSFER BKASH NAGAD }
enum ExpensePaymentMethod { BANK_TRANSFER BKASH NAGAD CASH_ADVANCE }
enum EventVendorState { PROPOSED FINANCE_CHECKED APPROVED REJECTED }
enum ExpenseRoute { VENDOR CASH_ADVANCE }
enum CashAdvanceState { ISSUED SUBMITTED RETURNED_FOR_CORRECTION SETTLED }
enum ReceiptCheckOutcome { PENDING CONFIRMED NOT_CONFIRMED UNREACHABLE }
enum CashLineState { SUBMITTED ACCEPTED REJECTED }
// FinancialOperation gains VENDOR_PAYMENT_CREATE

model Vendor { id, legalName, contactPhone, payoutMethod VendorPayoutMethod, payoutAccountNumber, payoutAccountName, bankName?, bankBranch?, createdById?, createdAt; @@unique([payoutMethod, payoutAccountNumber]) }
model EventVendor { id, eventId, vendorId, state EventVendorState @default(PROPOSED), proposedById?, checkedById?, checkNote?, checkedAt?, decidedById?, decisionNote?, decidedAt?, createdAt, updatedAt; @@unique([eventId, vendorId]) }
model ExpenseQuotation { id, expenseRequestId, supplierName, normalizedSupplierName, amount Decimal(12,2), selected Boolean @default(false), createdAt; @@unique([expenseRequestId, normalizedSupplierName]) }
model VendorInvoice { id, eventId, expenseRequestId, vendorId, invoiceNumber, normalizedInvoiceNumber, invoiceDate DateTime @db.Date, totalAmount Decimal(12,2), recordedById?, createdAt; @@unique([vendorId, normalizedInvoiceNumber]) }
model CashAdvance { id, eventId, expenseRequestId @unique, custodianId, amount Decimal(12,2), state CashAdvanceState @default(ISSUED), issuedById?, issuedAt, issueReference, returnedAmount Decimal(12,2) @default(0), returnReference?, returnReceivedById?, submittedAt?, settledById?, settledAt? }
model CashAdvanceLine { id, cashAdvanceId, description, merchantName, merchantPhone, normalizedMerchantPhone, receiptNumber?, normalizedReceiptNumber?, receiptDate DateTime @db.Date, amount Decimal(12,2), drawnAt?, checkSelected Boolean @default(false), checkOutcome ReceiptCheckOutcome @default(PENDING), checkNote?, checkedById?, checkedAt?, state CashLineState @default(SUBMITTED), decisionNote?, createdAt }
```

- Changed columns: `Event.directPaymentRequired Boolean @default(true)`; `ExpenseRequest.route ExpenseRoute?`, `eventVendorId?`, `lowestQuoteJustification?`, `closedOutAt?`, `closedOutById?`, `closedOutReason?`; `ExpenseRecord.paymentMethod ExpensePaymentMethod?`, `transactionReference?`, `normalizedTransactionReference?`, `vendorInvoiceId?`, `cashAdvanceLineId? @unique`, `confirmedById?`, `confirmedAt?`; `SupportingDocument.contentSha256 String? @db.Char(64)`, `expenseQuotationId? @unique`, `vendorInvoiceId? @unique`, `cashAdvanceLineId? @unique`; `Complaint.expenseRecordId?`.
- Produces, from `fixtures.ts`:
  - `createControlledEvent(status?: EventStatus): Promise<Team>` where `Team = { eventId, admin, manager, finance, approver, student: Actor }` and `Actor = { id: string; token: string; user: AuthenticatedUser }`
  - `api(actor: Actor | null, method: string, path: string, body?: unknown | FormData, headers?: Record<string, string>): Promise<{ status: number; body: any }>`
  - `pdf(label: string): Blob` returns a valid PDF whose bytes differ by label.
  - `cleanupFixtures(): Promise<void>` deletes only IDs this run created.
  - `startFixtureServer(): Promise<void>`, `stopFixtureServer(): Promise<void>`

- [ ] **Step 1: Write the failing test** in `schema.test.ts`:

```ts
test("existing events stay outside the controls", ...)   // insert an event with raw SQL before the default applies is not possible, so assert the migration SQL contains ADD COLUMN "directPaymentRequired" BOOLEAN NOT NULL DEFAULT false followed by ALTER COLUMN "directPaymentRequired" SET DEFAULT true
test("new events default to controlled", ...)            // prisma.event.create without the field => directPaymentRequired === true
test("a transaction reference cannot be reused", ...)    // second ExpenseRecord with same paymentMethod + normalizedTransactionReference => P2002 or 23505
test("a voided payment releases its reference", ...)     // void the first, create the second => succeeds
test("the same invoice file cannot be stored twice", ...) // two SupportingDocument rows with same contentSha256 linked to invoices => unique violation
test("one custodian holds one open advance", ...)        // second non-SETTLED CashAdvance for the same custodianId => unique violation; allowed once the first is SETTLED
test("a merchant receipt number cannot repeat", ...)     // two lines with same normalizedMerchantPhone + normalizedReceiptNumber => unique violation; two with null numbers succeed
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx tsx --test scripts/direct-payments/schema.test.ts` in `backend/`
Expected: FAIL, fixtures or the new columns are missing.

- [ ] **Step 3: Write the schema and migration**

The migration adds `directPaymentRequired` with `DEFAULT false`, then sets the default to `true`, so existing rows stay uncontrolled. Add in raw SQL:

```sql
CREATE UNIQUE INDEX "ExpenseRecord_active_transaction_reference" ON "ExpenseRecord"("paymentMethod", "normalizedTransactionReference") WHERE "normalizedTransactionReference" IS NOT NULL AND "state" <> 'VOIDED';
CREATE UNIQUE INDEX "SupportingDocument_evidence_sha256" ON "SupportingDocument"("contentSha256") WHERE "contentSha256" IS NOT NULL AND ("vendorInvoiceId" IS NOT NULL OR "cashAdvanceLineId" IS NOT NULL OR "expenseRecordId" IS NOT NULL);
CREATE UNIQUE INDEX "CashAdvance_one_open_per_custodian" ON "CashAdvance"("custodianId") WHERE "state" <> 'SETTLED';
CREATE UNIQUE INDEX "CashAdvanceLine_merchant_receipt" ON "CashAdvanceLine"("normalizedMerchantPhone", "normalizedReceiptNumber") WHERE "normalizedReceiptNumber" IS NOT NULL;
```

Apply with `npx prisma migrate deploy` and `npx prisma generate` against the disposable database.

- [ ] **Step 4: Keep old-flow verifiers on the old flow**

Set `directPaymentRequired: false` on events those scripts create to exercise the old expense flow.

- [ ] **Step 5: Run the tests and the regressions**

Run in `backend/`: `npx tsx --test scripts/direct-payments/schema.test.ts && npm run -s build && npm run -s verify:types && npm run -s verify:finance && npm run -s verify:security-financial-replay && npm run -s verify:event-workspaces`
Expected: all PASS.

- [ ] **Step 6: Commit**

---

### Task 3: Vendors

**Files:**
- Create: `direct-payments.access.ts`, `direct-payments.mappers.ts`, `direct-payments.validation.ts`, `direct-payments.controller.ts`, `direct-payments.routes.ts`, `services/vendors.service.ts`, `index.ts` in `backend/src/modules/direct-payments/`
- Modify: `backend/src/routes/index.ts`
- Test: `backend/scripts/direct-payments/vendors.test.ts`

**Interfaces:**
- Consumes: `normalizePhone`, Task 2 fixtures.
- Produces: `assertControlledEvent(event: { directPaymentRequired: boolean }): void` (409 otherwise), and `mapEventVendor(row, viewer: AuthenticatedUser)` which returns `payoutAccountNumber` only for that event's Finance Controller or Organizational Approver, and `null` otherwise.

- [ ] **Step 1: Write the failing tests**

```ts
test("an organizer can propose a vendor", ...)                // manager POST => 201, state PROPOSED
test("an organizer cannot see the payout account", ...)       // manager GET => payoutAccountNumber === null; finance GET => the number
test("the student and foreign-event finance are refused", ...) // 403 on list and propose
test("only finance can check a vendor", ...)                  // manager and approver => 403; finance CONFIRMED => FINANCE_CHECKED
test("approval requires the finance check", ...)              // approver on PROPOSED => 409
test("only the approver can approve", ...)                    // finance => 403; approver => APPROVED
test("the checker cannot also approve", ...)                  // same account holding both active roles => 409
test("one payout account maps to one vendor", ...)            // proposing the same account again in another event reuses Vendor.id
test("a different name on a known account is refused", ...)   // same account, different legalName => 409
test("payout details cannot be edited", ...)                  // no PATCH route: PATCH => 404
test("every transition writes an audit record", ...)          // auditLog count for vendors.propose, vendors.check, vendors.decide
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx tsx --test scripts/direct-payments/vendors.test.ts` in `backend/`
Expected: FAIL with 404 on the new routes.

- [ ] **Step 3: Implement the vendor routes from the API contract**

- [ ] **Step 4: Run the tests**

Expected: PASS, 11 tests. Also run `npm run -s build`.

- [ ] **Step 5: Commit**

---

### Task 4: Expense route, vendor and quotations

**Files:**
- Create: `backend/src/modules/direct-payments/services/expense-routes.service.ts`
- Modify: `backend/src/modules/requests/services/requests.service.ts` (create, update and submit expense requests), `requests.mappers.ts`, `requests.repository.ts` include, `direct-payments.routes.ts`, `direct-payments.controller.ts`, `direct-payments.validation.ts`, `backend/src/utils/upload-utils.ts`
- Test: `backend/scripts/direct-payments/requests.test.ts`

**Interfaces:**
- Consumes: `requiresThreeQuotes`, `normalizeName`, `financePolicy`.
- Produces: `assertExpenseRequestReadyToSubmit(request, tx): Promise<void>` called by `submitExpenseRequest` and by create-with-submit for controlled events; `StoredUpload` gains `contentSha256: string`, computed from the file buffer in `storeValidatedUpload`.

Rulings for this task: in a controlled event, `createExpenseRequest` with `submit` not `false` returns 409 (a route must be set first), and a draft may be created with no document. The `VENDOR` route's quotation documents satisfy the document requirement. The `CASH_ADVANCE` route keeps the existing supporting-document requirement.

- [ ] **Step 1: Write the failing tests**

```ts
test("a vendor request needs an approved vendor", ...)            // PROPOSED vendor => submit 409
test("a vendor request needs a quotation", ...)                   // none => submit 409
test("the amount must equal the selected quotation", ...)         // mismatch => submit 409
test("three different suppliers are required at the threshold", ...) // 10000.00 with 2 => 409; 3 => submitted
test("three quotations cannot share one file", ...)               // same bytes => 409 at upload
test("splitting across requests still needs three quotes", ...)   // approved 6000.00 + new 4000.00, same vendor and category, one quote => 409
test("a dearer choice needs a written reason", ...)               // selected not lowest, no justification => 409
test("a cash request stays within the advance limit", ...)        // 5000.01 => 409; 5000.00 => submitted
test("cash requests stop at the event total", ...)                // approved and pending cash 20000.00 + 0.01 => 409
test("the requester alone can edit quotations", ...)              // another manager => 403
test("an approved request cannot change vendor or amount", ...)   // route PATCH and quotation POST after approval => 409
test("uncontrolled events still use the old request flow", ...)   // directPaymentRequired false => create with document and submit succeeds
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx tsx --test scripts/direct-payments/requests.test.ts` in `backend/`
Expected: FAIL.

- [ ] **Step 3: Implement the route, quotation and submit rules**

- [ ] **Step 4: Run the tests and regressions**

Run in `backend/`: `npx tsx --test scripts/direct-payments/requests.test.ts && npm run -s build && npm run -s verify:finance && npm run -s verify:event-workspaces`
Expected: PASS.

- [ ] **Step 5: Commit**

---

### Task 5: Payments, invoices and confirmation

**Files:**
- Create: `backend/src/modules/direct-payments/services/payments.service.ts`
- Modify: `requests.service.ts` (`createExpenseRecord`, `settleExpenseRecord`, `voidExpenseRecord`), `backend/src/modules/documents/services/documents.service.ts`, `documents.repository.ts`, `direct-payments.routes.ts`, `direct-payments.controller.ts`, `direct-payments.validation.ts`, `direct-payments.mappers.ts`, `expense-routes.service.ts` (close-out)
- Test: `backend/scripts/direct-payments/payments.test.ts`

**Interfaces:**
- Consumes: `normalizeReference`, `dhakaDate`, `fitsWithinLimit`, `financialTransaction`, `findFinancialReplay`, `recordFinancialResult`, `financialInputHash`, `markReportsStaleForEvent`.
- Produces: `paymentsService.recordPayment(actor, input, files, requestKey, audit)`, `confirmPayment(actor, expenseRecordId, audit)`, `rejectPayment(actor, expenseRecordId, reason, audit)`; `resolveDocumentEventId` handles quotation, invoice and cash-line documents.

Rulings for this task: `reject` accepts `RECORDED` and `SETTLED` payments and voids them with a reason. `reject` refuses records linked to a cash line. In controlled events the old `POST /requests/expense-records` and `settle` routes return 409, and the old `void` route works only on `RECORDED`. Close-out is refused while a payment on the request awaits confirmation.

- [ ] **Step 1: Write the failing tests**

```ts
test("finance records a payment that does not count yet", ...)      // 201, state RECORDED, totals exclude it
test("only finance can record a payment", ...)                       // manager, approver, foreign finance => 403
test("payment over the approved amount is refused", ...)             // 409
test("invoices over the approved amount are refused", ...)           // 409
test("payments over the invoice total are refused", ...)             // 409
test("two simultaneous payments cannot exceed the limit", ...)       // Promise.all of two 600.00 on 1000.00 => one 201, one 409
test("a retried payment returns the original", ...)                  // same Idempotency-Key => same id, one row, one audit record
test("a reference typed differently is still a duplicate", ...)      // "trx 12 ab" then "TRX12AB" in another event => 409
test("an invoice number cannot serve two requests", ...)             // 409
test("instalments may share an invoice", ...)                        // two payments, one invoice, same request => both 201
test("a reused file is refused and nothing stays in storage", ...)   // 409, stored file count unchanged
test("the method must match the vendor", ...)                        // BKASH vendor paid by NAGAD => 409
test("payment before approval is refused", ...)                      // paidAt earlier Dhaka date => 409
test("a payment made today in Dhaka is accepted", ...)               // paidAt 00:30 Dhaka time => 201
test("a future payment is refused", ...)                             // tomorrow in Dhaka => 409
test("a vendor no longer approved cannot be paid", ...)              // 409
test("the approver confirms and spending counts", ...)               // SETTLED, confirmedById set, reports marked stale
test("finance cannot confirm a payment", ...)                        // 403
test("the recorder cannot confirm their own payment", ...)           // account holding both roles => 409
test("rejecting frees the reference for correction", ...)            // VOIDED with reason, same reference accepted again
test("old expense routes are closed for controlled events", ...)     // create 409, settle 409, void on SETTLED 409
test("invoice documents respect event scope", ...)                   // foreign finance => 403; own finance => 200
test("close-out needs a reason and no pending payment", ...)         // missing reason 400; pending payment 409; otherwise 200
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx tsx --test scripts/direct-payments/payments.test.ts` in `backend/`
Expected: FAIL.

- [ ] **Step 3: Implement the payment service and route guards**

- [ ] **Step 4: Run the tests and regressions**

Run in `backend/`: `npx tsx --test scripts/direct-payments/payments.test.ts && npm run -s build && npm run -s verify:finance && npm run -s verify:security-financial-replay && npm run -s verify:security-uploads && npm run -s verify:event-workspaces`
Expected: PASS.

- [ ] **Step 5: Commit**

---

### Task 6: Cash advances

**Files:**
- Create: `backend/src/modules/direct-payments/services/cash-advances.service.ts`
- Modify: `direct-payments.routes.ts`, `direct-payments.controller.ts`, `direct-payments.validation.ts`, `direct-payments.mappers.ts`
- Test: `backend/scripts/direct-payments/cash-advances.test.ts`

**Interfaces:**
- Consumes: `pickReceiptSample`, `isAdvanceBalanced`, `dhakaDate`, `normalizePhone`, `normalizeReference`, `financePolicy`.
- Produces: `cashAdvancesService` with `issue`, `addLine`, `removeLine`, `submit`, `checkLine`, `recordReturn`, `sendBack`, `settle`; `mapCashAdvance(row, viewer)` omits `checkSelected`, `checkOutcome` and `checkNote` for the custodian until the advance is `SETTLED`.

Rulings for this task: each submit draws only from lines with `drawnAt = null`, sets `drawnAt` on all of them, and selects `receiptSampleSize(pool.length)` lines. Settlement creates one `SETTLED` `ExpenseRecord` per accepted line with `paymentMethod: CASH_ADVANCE`, `cashAdvanceLineId`, and `confirmedById` set to the approver.

- [ ] **Step 1: Write the failing tests**

```ts
test("finance issues an advance equal to the approved request", ...)     // 201, state ISSUED
test("an advance needs an approved cash request", ...)                   // vendor route or unapproved => 409
test("the custodian must be an organizer on this event", ...)            // finance or outsider as custodian => 409
test("one open advance blocks another anywhere", ...)                    // second event => 409
test("only the custodian can add receipts", ...)                         // other manager => 403
test("a receipt dated before issue is refused", ...)                     // 409
test("a receipt dated today in Dhaka is accepted", ...)                  // 00:30 Dhaka => 201
test("the same receipt number from one merchant is refused", ...)        // +880 and 0 forms => 409
test("the same receipt file is refused and leaves no upload", ...)       // 409, storage unchanged
test("submitting draws twenty percent of receipts", ...)                 // 6 lines => 2 selected
test("the custodian cannot see which receipts were picked", ...)         // response has no checkSelected key
test("only finance can record a merchant check", ...)                    // custodian and approver => 403
test("only picked receipts can be checked", ...)                         // unpicked => 409
test("settling waits for every picked receipt", ...)                     // PENDING => 409
test("a merchant who denies a receipt forces rejection", ...)            // accepted: true on NOT_CONFIRMED => 409
test("an unreachable merchant needs a written reason", ...)              // no note => 409; with note => accepted
test("the advance must balance to the paisa", ...)                       // off by 0.01 => 409
test("a rejected receipt must be repaid", ...)                           // reject 100.00, return 100.00 more => settles
test("settlement itemizes each accepted receipt", ...)                   // n SETTLED ExpenseRecords, amounts match
test("finance cannot settle an advance", ...)                            // 403
test("a corrected advance draws again from new receipts only", ...)      // send back, add line, submit => only new line in pool
test("settling frees the custodian for another advance", ...)            // new advance => 201
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx tsx --test scripts/direct-payments/cash-advances.test.ts` in `backend/`
Expected: FAIL.

- [ ] **Step 3: Implement the cash advance service**

- [ ] **Step 4: Run the tests**

Run in `backend/`: `npx tsx --test scripts/direct-payments/cash-advances.test.ts && npm run -s build`
Expected: PASS.

- [ ] **Step 5: Commit**

---

### Task 7: Closing gates

**Files:**
- Create: `backend/src/modules/direct-payments/close-blockers.ts`
- Modify: `reconciliation.service.ts`, `reconciliation.types.ts`, `reconciliation.repository.ts`, `backend/src/modules/events/services/events.service.ts`
- Test: `backend/scripts/direct-payments/closing.test.ts`

**Interfaces:**
- Consumes: `buildCloseBlockers`, `CloseBlocker`.
- Produces: `getDirectPaymentCloseBlockers(event: { id: string; directPaymentRequired: boolean }, db: DbClient): Promise<CloseBlocker[]>`, returning `[]` for uncontrolled events. `ReconciliationWarning.severity` gains `"blocking"`. New warning code `POSSIBLE_DUPLICATE_RECEIPT` with severity `"warning"`.

A vendor-route request is resolved when its settled payments equal the approved amount or it is closed out. A cash-route request is resolved when its advance is `SETTLED` or it is closed out.

- [ ] **Step 1: Write the failing tests**

```ts
test("a report lists each blocker", ...)                     // generate => 201 with severity "blocking" warnings
test("finalizing is refused while a payment is unconfirmed", ...)   // 409 naming the blocker
test("finalizing is refused while an advance is open", ...)         // 409
test("finalizing is refused while a request awaits a decision", ...) // 409
test("finalizing is refused for an unresolved approval", ...)       // partly paid, no close-out => 409
test("a closed-out underspend no longer blocks", ...)               // finalize => 200
test("the event cannot move to CLOSED with blockers", ...)          // 409; passes after resolving
test("matching receipts raise a warning without blocking", ...)     // same merchant, amount, date => POSSIBLE_DUPLICATE_RECEIPT, finalize => 200
test("uncontrolled events are not gated", ...)                      // directPaymentRequired false => finalize and close succeed
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx tsx --test scripts/direct-payments/closing.test.ts` in `backend/`
Expected: FAIL.

- [ ] **Step 3: Implement the blockers and wire both gates**

- [ ] **Step 4: Run the tests and regressions**

Run in `backend/`: `npx tsx --test scripts/direct-payments/closing.test.ts && npm run -s build && npm run -s verify:finance && npm run -s verify:event-workspaces`
Expected: PASS.

- [ ] **Step 5: Commit**

---

### Task 8: Public itemization and student concerns

**Files:**
- Modify: `reconciliation.service.ts`, `reconciliation.repository.ts`, `reconciliation.types.ts`, `backend/src/modules/public/types/public.types.ts`, `public.mappers.ts`, `backend/src/modules/complaints/services/complaints.service.ts`, `complaints.repository.ts`, `complaints.validation.ts`, complaint mappers
- Test: `backend/scripts/direct-payments/public.test.ts`

**Interfaces:**
- Produces: `ReconciliationBreakdownLine` gains optional `expenseRecordId?: string`, `vendorName?: string`, `paymentType?: "BANK_TRANSFER" | "BKASH" | "NAGAD" | "CASH"`, `paidOn?: string` (`YYYY-MM-DD`). Cash lines use the merchant name as `vendorName`. `createComplaintSchema` body gains `expenseRecordId?: cuid`.

- [ ] **Step 1: Write the failing tests**

```ts
test("published lines show vendor, type and date", ...)      // vendorName, paymentType, paidOn present
test("cash lines show the merchant and type CASH", ...)
test("public output carries no private payment details", ...) // JSON.stringify(summary) excludes the account number, reference, phone and custodian name
test("older summaries still load", ...)                      // snapshot payload without new fields => 200
test("a student can report a concern on a published line", ...) // 201 with expenseRecordId stored
test("a concern needs an expense from the published summary", ...) // unpublished or foreign record => 404
test("a concern on an expense needs its event", ...)          // missing eventId => 400
test("reviewers see the linked expense", ...)                 // complaint review response includes expenseRecordId
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx tsx --test scripts/direct-payments/public.test.ts` in `backend/`
Expected: FAIL.

- [ ] **Step 3: Implement itemization and the complaint link**

- [ ] **Step 4: Run the whole backend suite**

Run in `backend/`: `npm run -s verify:direct-payments && npm run -s build && npm run -s verify:types && npm run -s verify:project-audit`
Expected: PASS.

- [ ] **Step 5: Commit**

---

### Task 9: Vendor and expense request screens

**Files:**
- Create: `frontend/src/lib/api/direct-payments.ts`, `frontend/src/lib/direct-payments.ts`, `frontend/src/components/internal/direct-payments/vendor-panel.tsx`, `quotation-panel.tsx`, `frontend/src/app/dashboard/events/[slug]/vendors/page.tsx`
- Modify: `frontend/src/types`, `frontend/src/app/dashboard/events/[slug]/expense-requests/page.tsx`, `frontend/src/components/internal/requests-actions.tsx`, the event workspace navigation in `frontend/src/components/shell/workspace-sidebar.tsx` (or the file that defines its links)
- Test: `frontend/scripts/verify-direct-payment-ui.ts`

**Interfaces:**
- Produces, from `frontend/src/lib/direct-payments.ts`: `vendorStateLabel(state)`, `paymentMethodLabel(method)`, `quotationsRequired(amount: string, priorTotal: string): 1 | 3`, `canReviewVendor(roles: string[], state: string): "check" | "decide" | null`.

Use the existing Fanfold Ledger classes and UI primitives. Copy is sentence case and describes actions in plain words.

- [ ] **Step 1: Write the failing tests** with `node:test` for the helper functions:

```ts
test("three quotations start at the threshold", () => { assert.equal(quotationsRequired("9999.99", "0.00"), 1); assert.equal(quotationsRequired("10000.00", "0.00"), 3); });
test("earlier purchases count", () => assert.equal(quotationsRequired("4000.00", "6000.00"), 3));
test("finance checks and the approver decides", () => { assert.equal(canReviewVendor(["FINANCIAL_CONTROLLER"], "PROPOSED"), "check"); assert.equal(canReviewVendor(["ORGANIZATIONAL_APPROVER"], "FINANCE_CHECKED"), "decide"); assert.equal(canReviewVendor(["EVENT_MANAGEMENT_USER"], "PROPOSED"), null); });
```

- [ ] **Step 2: Add `"verify:direct-payment-ui": "tsx --test scripts/verify-direct-payment-ui.ts"` to `frontend/package.json` and watch it fail**

Run: `npm run -s verify:direct-payment-ui --workspace frontend`
Expected: FAIL, the module is missing.

- [ ] **Step 3: Build the helpers, vendors page and request form changes**

- [ ] **Step 4: Run the checks**

Run: `npm run -s verify:direct-payment-ui --workspace frontend && npx tsc --noEmit -p frontend && npm run -s lint --workspace frontend`
Expected: PASS.

- [ ] **Step 5: Commit**

---

### Task 10: Payment, cash advance and reconciliation screens

**Files:**
- Create: `frontend/src/components/internal/direct-payments/payment-form.tsx`, `payment-review.tsx`, `cash-advance-panel.tsx`, `close-blockers.tsx`, `frontend/src/app/dashboard/events/[slug]/cash-advances/page.tsx`
- Modify: `frontend/src/app/dashboard/events/[slug]/expense-records/page.tsx`, `frontend/src/app/dashboard/events/[slug]/reconciliation/page.tsx`, `frontend/src/lib/direct-payments.ts`, `frontend/src/lib/api/direct-payments.ts`, workspace navigation
- Test: `frontend/scripts/verify-direct-payment-ui.ts`

**Interfaces:**
- Consumes: Task 9 helpers and API client.
- Produces: `advanceBalance(issued: string, accepted: string[], returned: string): { remaining: string; balanced: boolean }` using `sumExactMoney` from `@/lib/format`; `blockerActionLabel(code: string): string`.

- [ ] **Step 1: Write the failing tests**

```ts
test("the balance shows what is left to explain", () => assert.deepEqual(advanceBalance("500.00", ["300.00","100.00"], "50.00"), { remaining: "50.00", balanced: false }));
test("an exact balance can be settled", () => assert.equal(advanceBalance("500.00", ["450.00"], "50.00").balanced, true));
test("each close blocker names the next action", () => assert.equal(blockerActionLabel("PAYMENT_AWAITING_CONFIRMATION"), "Confirm or reject the waiting payments"));
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm run -s verify:direct-payment-ui --workspace frontend`
Expected: FAIL.

- [ ] **Step 3: Build the screens**

Controlled events show the payment form in place of the old expense record form. The custodian's view never shows which receipts were picked.

- [ ] **Step 4: Run the checks**

Run: `npm run -s verify:direct-payment-ui --workspace frontend && npx tsc --noEmit -p frontend && npm run -s lint --workspace frontend`
Expected: PASS.

- [ ] **Step 5: Commit**

---

### Task 11: Public page, documentation and full verification

**Files:**
- Modify: `frontend/src/app/financial-summaries/[eventLookup]/page.tsx`, `frontend/src/types`, the student complaint form page and component, `docs/PROJECT_STATE.md`, `docs/architecture-decisions.md`, `docs/setup-notes.md`
- Test: `frontend/scripts/verify-direct-payment-ui.ts`

**Interfaces:**
- Produces: `expenseLineDetails(line): { vendor: string | null; paymentType: string | null; paidOn: string | null; concernHref: string | null }`. `concernHref` is `null` when `expenseRecordId` is absent.

- [ ] **Step 1: Write the failing tests**

```ts
test("an older summary line has no extra details", () => assert.deepEqual(expenseLineDetails({ key: "expense-1", label: "Tea", segment: "Food", amount: "10.00", recordCount: 1 }), { vendor: null, paymentType: null, paidOn: null, concernHref: null }));
test("an itemized line links to a concern about it", () => assert.match(expenseLineDetails({ key: "expense-1", label: "Tea", segment: "Food", amount: "10.00", recordCount: 1, expenseRecordId: "c1", vendorName: "Rahim Traders", paymentType: "BKASH", paidOn: "2026-11-19" }).concernHref!, /expenseRecordId=c1/));
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm run -s verify:direct-payment-ui --workspace frontend`
Expected: FAIL.

- [ ] **Step 3: Build the itemized public lines and the concern form link, then update the docs**

Record in `docs/PROJECT_STATE.md` what was verified and what was not.

- [ ] **Step 4: Run the full verification**

Run in the repository root:

```bash
npm run -s verify:direct-payments --workspace backend
npm run -s verify:project-audit --workspace backend
npm run -s verify:client --workspace frontend
npm run -s verify:pdf --workspace frontend
npm run -s verify:ui --workspace frontend
npm run -s verify:direct-payment-ui --workspace frontend
npm run -s build --workspace frontend
```

Expected: all PASS. Report any failure by name.

- [ ] **Step 5: Commit**
