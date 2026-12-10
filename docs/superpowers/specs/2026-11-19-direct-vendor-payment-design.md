# Direct Vendor Payment Design

Status: awaiting owner approval. Nothing in this document has been built.

## Why this exists

Event budgets are deposited with the finance and accounts department. Today organizers withdraw the money, spend it, and justify it afterwards with receipts. Those receipts can be duplicated or faked, and an auditor has little way to tell.

The fix is to remove the opportunity. Organizers stop holding money. Finance pays the vendor directly, so the evidence of spending is a payment finance made, not a paper an organizer brought back. Cash remains only as a small, capped, named exception.

Success means an organizer cannot get money out of an event by presenting a document, and every taka published to students traces back to an approval, a vendor and a payment.

## Goals

- Organizers request spending but never receive vendor money.
- A payment cannot exceed what was approved, and cannot be recorded for an unapproved vendor.
- One transaction, invoice or receipt cannot justify two expenses, in any event.
- The person who records a payment is never the person who confirms it.
- Cash advances are capped, personal, and fully accounted for to the paisa.
- An event cannot be closed while money is unexplained.
- Students can see itemized spending and report a concern about a specific item.

## Non-goals

- Connecting to bank, bKash or Nagad systems. References are typed in and checked by a person.
- Detecting forged images with OCR or AI.
- A vendor login or portal.
- Rewriting the records of events that already exist.
- Vendor refunds and transfer fees. A wrong payment is voided and re-recorded. Transfer fees stay outside event spending.

## Anti-goals

The work has failed, even if it functions, if:

- Finance can record and confirm its own payment.
- An organizer can reach a vendor's payout account number.
- A public page exposes payout accounts, transaction references, phone numbers or the names of cash custodians.
- Existing events stop working or their published figures change.

## Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| **Direct vendor payment, capped cash as the exception** | Prevents the most fraud. Finance must change how it pays. | **Chosen by the owner.** Finance confirmed it can pay vendors directly. |
| Controlled cash advances with stronger receipt checks | Easier to adopt, but organizers still hold money, so fake receipts remain possible. | Rejected as the main route. Kept for small cash needs only. |
| Receipt checks only | Least work, but only detects some fraud after the money has gone. | Rejected. |

## How money moves

### Vendor payment (the normal route)

1. **Vendor is approved for the event.** An organizer or the Finance Controller proposes a vendor. The Finance Controller phones the vendor and confirms the payout account. The Organizational Approver approves the vendor for this event.
2. **Organizer requests the expense.** The request names the approved vendor, the item and the amount, with quotations attached.
3. **Approver decides.** On approval, the amount and vendor are locked and the amount becomes the spending limit.
4. **Finance pays the vendor** from the department's account, then records the invoice, the transaction reference and the payment proof.
5. **Approver confirms the payment** against the department's statement. Only then does it count as spent.

### Cash advance (the exception)

1. An organizer requests a cash expense, within the cap. The approver approves it.
2. The Finance Controller issues the cash to one named team member, the custodian.
3. The custodian submits every receipt and returns any unspent cash.
4. The server picks a random sample of receipts. The Finance Controller phones those merchants. The custodian cannot see which were picked.
5. The approver settles the advance only when accepted receipts + returned cash = amount issued, exactly.

A custodian with an open advance anywhere cannot receive another one.

## Who does what

| Action | Event Admin / Event Manager | Finance Controller | Organizational Approver |
|---|---|---|---|
| Propose a vendor | Yes | Yes | No |
| Check a vendor by phone | No | Yes | No |
| Approve a vendor for the event | No | No | Yes |
| Request an expense | Yes | No | No |
| Approve an expense | No | No | Yes (existing) |
| Record a payment and invoice | No | Yes | No |
| Confirm or reject a payment | No | No | Yes |
| Issue an advance, record returned cash, phone merchants | No | Yes | No |
| Submit advance receipts | Custodian only | No | No |
| Settle an advance | No | No | Yes |

All checks are enforced in the backend for lists, direct IDs, documents and mutations, using active `EventTeamMember` assignments. System Admins gain no operational power here. Every state change writes its audit record in the same transaction.

## Rules the system enforces

### Vendors

- Payout details are immutable. A changed account is a new vendor, which must be checked and approved again.
- One payout account belongs to one vendor (`payoutMethod` + `payoutAccountNumber` is unique).
- Payout account numbers are returned only to the Finance Controller and Organizational Approver of an event linked to that vendor. Everyone else sees the vendor name.
- The checker and the approver must be different accounts.

### Expense requests (events under these controls)

- Submitting requires a route: `VENDOR` or `CASH_ADVANCE`.
- The `VENDOR` route requires an approved event vendor and at least one quotation. The request amount must equal the selected quotation.
- At or above the three-quote threshold, three quotations from three different suppliers are required, each with a different file.
- If the selected quotation is not the lowest, a written justification is required.
- **Splitting is counted.** The threshold applies to the running total for the same vendor and category within the event, so one purchase cannot be divided to avoid it.

### Payments

A payment is refused unless all of these hold:

- The request is approved, on the `VENDOR` route, in the same event, and not closed out.
- The vendor is still approved for the event, and the payment method matches the vendor's payout method.
- It has an invoice, a transaction reference and a payment proof file.
- The payment date is on or after the approval date, and not in the future.
- Invoices on the request total no more than the approved amount.
- Payments on an invoice total no more than the invoice.

A recorded payment is `RECORDED` and does not count as spending. Confirmation by the approver moves it to `SETTLED`. Rejection moves it to `VOIDED` with a reason.

### Duplicate blocking

These are refused across all events, by database constraint wherever possible:

| What | Rule |
|---|---|
| Transaction reference | Unique per payment method, ignoring case and spacing. A voided payment releases its reference so typing mistakes can be corrected. |
| Invoice number | Unique per vendor. One invoice belongs to one expense request. Instalments may share it. |
| Invoice, payment proof, receipt files | The same file (SHA-256 of its bytes) cannot be used twice. |
| Cash receipt | Merchant phone + receipt number is unique when a number is printed. |

Same merchant, amount and date on two different receipts is not blocked, because it can be legitimate. It appears as a reconciliation warning.

### Cash advances

- The advance equals its approved request and is within the per-advance cap and the per-event cash cap.
- The custodian must hold an active Event Admin or Event Manager assignment on the event.
- Receipt dates must fall between the issue date and the submission date.
- The server draws the sample with a cryptographic random source: 20% of receipts, rounded up, at least one.
- A merchant who does not confirm a receipt causes that receipt to be rejected, and its amount must be returned in cash.
- If a merchant cannot be reached, the approver may accept the receipt only with a written reason.
- Each accepted receipt becomes its own `SETTLED` expense record, so cash spending is itemized like everything else.

### Closing an event

Finalizing a reconciliation report and moving an event to `CLOSED` are both refused while any of these exist:

- A payment awaiting confirmation.
- An open cash advance.
- An expense request still awaiting a decision.
- An approved request that is neither fully paid nor formally closed out with a written reason.

Reports can still be generated while blockers exist, and they list each blocker, so finance can see what remains.

### Public itemization

Each published expense line shows the item, category, amount, payment date, payment type and vendor or merchant name. It never shows payout accounts, transaction references, phone numbers or custodian names.

Signed-in students can report a concern on a specific line. The report goes through the existing complaint workflow and is linked to that expense. The linked expense must appear in the event's published summary.

## Policy values

These are starting values, kept together in one backend configuration file.

| Policy | Starting value |
|---|---|
| Three quotations required at or above | ৳10,000 |
| Largest single cash advance | ৳5,000 |
| Total cash advances per event | ৳20,000 |
| Receipts phoned for checking | 20%, at least one |

## Data changes

**New tables**

- `Vendor`: legal name, contact phone, payout method, account number, account name, bank details. Immutable.
- `EventVendor`: event, vendor, state (`PROPOSED`, `FINANCE_CHECKED`, `APPROVED`, `REJECTED`), who proposed, checked and decided, with notes.
- `ExpenseQuotation`: request, supplier name, amount, selected flag, document.
- `VendorInvoice`: event, request, vendor, invoice number, date, total, document.
- `CashAdvance`: event, request (unique), custodian, amount, state (`ISSUED`, `SUBMITTED`, `RETURNED_FOR_CORRECTION`, `SETTLED`), issue and return details, who settled it.
- `CashAdvanceLine`: advance, description, merchant name and phone, receipt number and date, amount, sample flag, check outcome (`PENDING`, `CONFIRMED`, `NOT_CONFIRMED`, `UNREACHABLE`), acceptance state.

**Changed tables**

- `Event`: `directPaymentRequired`. Existing events are set to `false`. New events default to `true`.
- `ExpenseRequest`: route, event vendor, lowest-quote justification, close-out fields.
- `ExpenseRecord`: payment method, transaction reference, invoice, cash advance line, who confirmed and when.
- `SupportingDocument`: `contentSha256` and links to the new owners.
- `Complaint`: optional link to an expense record.

Partial unique indexes need raw SQL in the migration, as `20261010130000_financial_invariants` already does.

## Compatibility

- Events with `directPaymentRequired = false` keep today's behaviour exactly, including published summaries.
- For controlled events, the old routes change: creating an expense record without the new fields is refused, and the Finance Controller's direct `settle` route is refused in favour of approver confirmation.
- `documents.service.ts` must resolve the owning event for each new document type, otherwise those files become unreachable or mis-scoped.
- Old published summaries have no vendor fields, so the public page must treat them as optional.

## Screens

Built in the existing Fanfold Ledger design.

- **New:** event vendors page, cash advances page (issue, submit receipts, check, settle).
- **Changed:** expense request form (route, vendor, quotations), expense records page (record payment, confirm or reject), reconciliation page (blockers), public summary (itemized lines, report a concern).

## Testing

Work follows test-driven development: each behaviour gets a failing test first, watched failing for the right reason, then the smallest code that passes.

- **Rules without a database** (`verify:direct-payment-rules`): money totals, normalization of references, the sampling count, the split-purchase total and the close blockers, written as pure functions.
- **Real API against an isolated database** (`verify:direct-payments`): every rule above through HTTP with disposable fixtures, including each role being refused, cross-event access, and two simultaneous payments that together exceed the limit.
- **Regression:** `verify:finance`, `verify:event-workspaces`, `verify:security-financial-replay` and `verify:project-audit`. Their fixtures must set `directPaymentRequired: false` where they exercise the old flow.
- **Browser:** the workspace suites for the changed screens.

Build order, each slice shippable and tested before the next:

1. Rules and database changes.
2. Vendors.
3. Expense requests and quotations.
4. Payments, invoices and confirmation.
5. Cash advances.
6. Closing gates.
7. Public itemization and concerns.

## Delivery

Work happens on a new branch, `feature/direct-vendor-payments`, based on `security/next-upgrade`, so it inherits the redesigned screens. The uncommitted scalability work in the main checkout is left untouched. The migration is not applied to any real database as part of this work.

## What this cannot prevent

- **Collusion with a vendor**, such as an inflated price with a kickback. Quotations and public itemization make it harder and easier to spot.
- **A false vendor** controlled by an organizer. The phone check and the approver reduce this, but cannot rule it out.
- **Finance and the approver colluding.** Two people acting together can defeat a two-person control.
- **A mistyped or invented transaction reference.** The approver's check against the department's statement is what catches this, and it happens outside the system.
- **Altered copies of a receipt.** Changing one pixel produces a different file, so file matching only catches exact copies. The phone sample is the check for these.

## Decisions made on the owner's behalf

These can be changed during review.

1. The Organizational Approver is the independent confirmer of payments and settler of advances, because the role already exists and is separate from finance.
2. The vendor list is shared across events, but each event approves its own vendors, which keeps permissions tied to event assignments.
3. The policy values above are starting figures.
4. New events use these controls by default. Existing events do not.

## Left to the builder

File layout within the backend modules, route naming, the exact shape of API responses, and form layout within the existing design system.
