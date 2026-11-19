-- Vendor payments keep their idempotent result on the expense record, like other expense submissions.
ALTER TABLE "FinancialIdempotency" DROP CONSTRAINT "FinancialIdempotency_result_check";
ALTER TABLE "FinancialIdempotency" ADD CONSTRAINT "FinancialIdempotency_result_check" CHECK (
    ("operation" = 'INCOME_CREATE' AND "incomeRecordId" IS NOT NULL AND "expenseRecordId" IS NULL)
    OR ("operation" IN ('EXPENSE_CREATE', 'VENDOR_PAYMENT_CREATE') AND "expenseRecordId" IS NOT NULL AND "incomeRecordId" IS NULL)
);
