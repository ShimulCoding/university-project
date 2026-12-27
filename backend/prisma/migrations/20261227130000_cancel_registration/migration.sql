-- A student can cancel an unpaid registration. The row stays as history.
ALTER TABLE "Registration" ADD COLUMN "cancelledAt" TIMESTAMP(3);

-- One live registration per student and event; a cancelled one no longer blocks a new one.
DROP INDEX "Registration_eventId_studentId_key";
DROP INDEX "Registration_eventId_participantId_key";
CREATE UNIQUE INDEX "Registration_live_student" ON "Registration"("eventId", "studentId") WHERE "cancelledAt" IS NULL;
CREATE UNIQUE INDEX "Registration_live_participant" ON "Registration"("eventId", "participantId") WHERE "cancelledAt" IS NULL;
CREATE INDEX "Registration_participantId_idx" ON "Registration"("participantId");
