-- What a student needs before paying: where, how much, how to pay and whom to ask.
ALTER TABLE "Event"
  ADD COLUMN "venue" TEXT,
  ADD COLUMN "registrationFee" DECIMAL(12,2),
  ADD COLUMN "paymentInstructions" TEXT,
  ADD COLUMN "contactInfo" TEXT;

-- Why the event team removed an unpaid registration. The student sees it.
ALTER TABLE "Registration" ADD COLUMN "cancelReason" TEXT;
