-- The approver's reason for sending an advance back, readable by the custodian until resubmission.
ALTER TABLE "CashAdvance" ADD COLUMN "sendBackNote" TEXT;
