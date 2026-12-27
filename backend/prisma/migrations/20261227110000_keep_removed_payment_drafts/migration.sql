-- Removed quotations and cash receipts are kept as history instead of deleted.
ALTER TABLE "ExpenseQuotation" ADD COLUMN "removedAt" TIMESTAMP(3);
ALTER TABLE "CashAdvanceLine" ADD COLUMN "removedAt" TIMESTAMP(3);

-- Uniqueness applies to live rows only, so a corrected entry can replace a removed one.
DROP INDEX "ExpenseQuotation_expenseRequestId_normalizedSupplierName_key";
CREATE INDEX "ExpenseQuotation_expenseRequestId_idx" ON "ExpenseQuotation"("expenseRequestId");
CREATE UNIQUE INDEX "ExpenseQuotation_live_supplier" ON "ExpenseQuotation"("expenseRequestId", "normalizedSupplierName") WHERE "removedAt" IS NULL;
DROP INDEX "CashAdvanceLine_merchant_receipt";
CREATE UNIQUE INDEX "CashAdvanceLine_merchant_receipt" ON "CashAdvanceLine"("normalizedMerchantPhone", "normalizedReceiptNumber") WHERE "normalizedReceiptNumber" IS NOT NULL AND "removedAt" IS NULL;
