-- Why a vendor payment in a controlled event was voided. Uncontrolled events leave it empty.
ALTER TABLE "ExpenseRecord" ADD COLUMN "voidReason" TEXT;
