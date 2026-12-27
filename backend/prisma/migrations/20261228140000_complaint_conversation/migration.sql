-- Complaints about the event's own team never reach that team, and a complaint
-- handed to the System Admin stays with them until they hand it back.
ALTER TABLE "Complaint"
  ADD COLUMN "aboutEventTeam" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "withSystemAdmin" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Complaint_submittedById_idx" ON "Complaint"("submittedById");

-- What the submitter and the reviewers write to each other.
CREATE TABLE "ComplaintMessage" (
    "id" TEXT NOT NULL,
    "complaintId" TEXT NOT NULL,
    "authorId" TEXT,
    "authorRole" "RoleCode",
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ComplaintMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ComplaintMessage_complaintId_createdAt_idx" ON "ComplaintMessage"("complaintId", "createdAt");

ALTER TABLE "ComplaintMessage" ADD CONSTRAINT "ComplaintMessage_complaintId_fkey" FOREIGN KEY ("complaintId") REFERENCES "Complaint"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ComplaintMessage" ADD CONSTRAINT "ComplaintMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Complaints escalated to the System Admin before this change wait for them now.
UPDATE "Complaint" SET "withSystemAdmin" = true
WHERE "state" = 'ESCALATED' AND "eventId" IS NOT NULL AND 'SYSTEM_ADMIN' = (
  SELECT role."code"::text FROM "ComplaintRouting" routing JOIN "Role" role ON role."id" = routing."toRoleId"
  WHERE routing."complaintId" = "Complaint"."id" ORDER BY routing."createdAt" DESC LIMIT 1
);
