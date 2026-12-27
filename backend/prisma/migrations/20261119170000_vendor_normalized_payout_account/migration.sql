-- One payout account spelled two ways must resolve to one vendor.
-- Spaces and hyphens are removed and letters upper-cased; bKash and Nagad accounts keep digits only
-- and fold the +880 / 880 form into the local 0-prefixed form, matching normalizePayoutAccount().
ALTER TABLE "Vendor" ADD COLUMN "normalizedPayoutAccount" TEXT;

UPDATE "Vendor"
SET "normalizedPayoutAccount" = CASE
  WHEN "payoutMethod" = 'BANK_TRANSFER' THEN UPPER(REGEXP_REPLACE("payoutAccountNumber", '[[:space:]-]', '', 'g'))
  WHEN LENGTH(REGEXP_REPLACE("payoutAccountNumber", '[^0-9]', '', 'g')) = 13
    AND REGEXP_REPLACE("payoutAccountNumber", '[^0-9]', '', 'g') LIKE '88%'
    THEN SUBSTRING(REGEXP_REPLACE("payoutAccountNumber", '[^0-9]', '', 'g') FROM 3)
  ELSE REGEXP_REPLACE("payoutAccountNumber", '[^0-9]', '', 'g')
END;

ALTER TABLE "Vendor" ALTER COLUMN "normalizedPayoutAccount" SET NOT NULL;

DROP INDEX "Vendor_payoutMethod_payoutAccountNumber_key";

CREATE UNIQUE INDEX "Vendor_payoutMethod_normalizedPayoutAccount_key" ON "Vendor"("payoutMethod", "normalizedPayoutAccount");
