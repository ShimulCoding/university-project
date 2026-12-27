-- The department's student list. While it has active entries, self sign-up must
-- match one of them. Entries are switched off, never deleted.
CREATE TABLE "StudentRosterEntry" (
    "studentId" TEXT NOT NULL,
    "email" TEXT,
    "importedById" TEXT,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    CONSTRAINT "StudentRosterEntry_pkey" PRIMARY KEY ("studentId")
);

CREATE INDEX "StudentRosterEntry_removedAt_idx" ON "StudentRosterEntry"("removedAt");

ALTER TABLE "StudentRosterEntry" ADD CONSTRAINT "StudentRosterEntry_importedById_fkey" FOREIGN KEY ("importedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
