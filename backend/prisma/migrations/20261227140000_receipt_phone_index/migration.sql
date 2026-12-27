-- Possible duplicate receipts are looked up by the merchant's phone number.
CREATE INDEX "CashAdvanceLine_normalizedMerchantPhone_idx" ON "CashAdvanceLine"("normalizedMerchantPhone");
