import { prisma } from "../../config/prisma";
import type { DbClient } from "../../types/database";
import type { RosterRow } from "./roster-parser";

const active = { removedAt: null } as const;

export const studentRosterRepository = {
  async summary(db: DbClient = prisma) {
    const [entries, withoutEmail, latest] = await Promise.all([
      db.studentRosterEntry.count({ where: active }),
      db.studentRosterEntry.count({ where: { ...active, email: null } }),
      db.studentRosterEntry.findFirst({ where: active, orderBy: { importedAt: "desc" }, select: { importedAt: true } }),
    ]);
    return { entries, withoutEmail, updatedAt: latest?.importedAt ?? null };
  },

  async isInUse(db: DbClient = prisma) {
    return Boolean(await db.studentRosterEntry.findFirst({ where: active, select: { studentId: true } }));
  },

  findActive(studentId: string, db: DbClient = prisma) {
    return db.studentRosterEntry.findFirst({ where: { studentId, ...active }, select: { studentId: true, email: true } });
  },

  // One statement for thousands of rows: add new entries, refresh known ones.
  upsertMany(rows: RosterRow[], importedById: string, db: DbClient = prisma) {
    return db.$executeRaw`
      INSERT INTO "StudentRosterEntry" ("studentId", "email", "importedById", "importedAt", "removedAt")
      SELECT entry."studentId", NULLIF(entry."email", ''), ${importedById}, now(), NULL
      FROM unnest(${rows.map((row) => row.studentId)}::text[], ${rows.map((row) => row.email ?? "")}::text[]) AS entry("studentId", "email")
      ON CONFLICT ("studentId") DO UPDATE
        SET "email" = EXCLUDED."email", "importedById" = EXCLUDED."importedById", "importedAt" = EXCLUDED."importedAt", "removedAt" = NULL`;
  },

  removeAll(db: DbClient = prisma) {
    return db.studentRosterEntry.updateMany({ where: active, data: { removedAt: new Date() } });
  },
};
