import { Prisma, RoleCode } from "@prisma/client";

import { prisma } from "../../../config/prisma";
import type { DbClient } from "../../../types/database";

/** Everything somebody on an event team can have waiting for them, most urgent first. */
export const eventTaskCodes = [
  "PAYMENTS_TO_CHECK",
  "DECISIONS_TO_MAKE",
  "COMPLAINTS_TO_ANSWER",
  "BUDGET_TO_MAKE",
  "BUDGET_TO_SEND",
  "BUDGET_TO_CORRECT",
  "FUNDING_REQUESTS_TO_CORRECT",
  "EXPENSE_REQUESTS_TO_CORRECT",
  "INCOME_TO_CONFIRM",
  "EXPENSES_TO_RECORD",
  "EXPENSES_TO_SETTLE",
  "REPORT_TO_MAKE",
  "REPORT_TO_REVIEW",
  "REPORT_TO_FINALIZE",
  "REPORT_TO_PUBLISH",
] as const;
export type EventTaskCode = (typeof eventTaskCodes)[number];

type Task = { code: EventTaskCode; roles: RoleCode[]; count: (eventId: string, userId: string) => Prisma.Sql };

const { EVENT_ADMIN, EVENT_MANAGEMENT_USER, FINANCIAL_CONTROLLER, ORGANIZATIONAL_APPROVER, COMPLAINT_REVIEW_AUTHORITY } = RoleCode;
const organizers = [EVENT_ADMIN, EVENT_MANAGEMENT_USER];
const pending = Prisma.sql`('SUBMITTED', 'PENDING_REVIEW')`;

/** The newest closing report decides which closing step comes next; an outdated one has to be made again. */
const reportStep = (eventId: string, condition: Prisma.Sql) => Prisma.sql`
  SELECT COUNT(*) FROM "Event" e
  LEFT JOIN LATERAL (
    SELECT r."id", r."status", r."isStale" FROM "ReconciliationReport" r WHERE r."eventId" = e."id"
    ORDER BY r."createdAt" DESC, r."id" DESC LIMIT 1
  ) latest ON TRUE
  WHERE e."id" = ${eventId} AND e."status" IN ('COMPLETED', 'CLOSED') AND ${condition}`;

/** The newest version of the plan is the one people work on. */
const latestBudget = (eventId: string, state: Prisma.Sql) => Prisma.sql`
  SELECT COUNT(*) FROM "Budget" b WHERE b."eventId" = ${eventId} AND b."state" = ${state}
  AND NOT EXISTS (SELECT 1 FROM "Budget" newer WHERE newer."eventId" = b."eventId" AND newer."version" > b."version")`;

const tasks: Task[] = [
  {
    code: "PAYMENTS_TO_CHECK", roles: [FINANCIAL_CONTROLLER],
    count: (eventId) => Prisma.sql`SELECT COUNT(*) FROM "PaymentProof" p JOIN "Registration" r ON r."id" = p."registrationId"
      WHERE r."eventId" = ${eventId} AND r."cancelledAt" IS NULL AND p."state" = 'PENDING_VERIFICATION'`,
  },
  {
    code: "DECISIONS_TO_MAKE", roles: [ORGANIZATIONAL_APPROVER],
    count: (eventId) => Prisma.sql`SELECT
      (SELECT COUNT(*) FROM "Budget" WHERE "eventId" = ${eventId} AND "state" = 'SUBMITTED')
      + (SELECT COUNT(*) FROM "BudgetRequest" WHERE "eventId" = ${eventId} AND "state" IN ${pending})
      + (SELECT COUNT(*) FROM "ExpenseRequest" WHERE "eventId" = ${eventId} AND "state" IN ${pending})`,
  },
  {
    // The student wrote last, or nobody has answered yet.
    code: "COMPLAINTS_TO_ANSWER", roles: [COMPLAINT_REVIEW_AUTHORITY, ORGANIZATIONAL_APPROVER, EVENT_ADMIN],
    count: (eventId, userId) => Prisma.sql`SELECT COUNT(*) FROM "Complaint" c
      WHERE c."eventId" = ${eventId} AND c."state" IN ('SUBMITTED', 'UNDER_REVIEW', 'ROUTED', 'ESCALATED')
        AND NOT c."aboutEventTeam" AND NOT c."withSystemAdmin" AND c."submittedById" IS DISTINCT FROM ${userId}
        AND (SELECT m."authorRole" FROM "ComplaintMessage" m WHERE m."complaintId" = c."id" ORDER BY m."createdAt" DESC, m."id" DESC LIMIT 1) IS NULL`,
  },
  {
    code: "BUDGET_TO_MAKE", roles: organizers,
    count: (eventId) => Prisma.sql`SELECT COUNT(*) FROM "Event" e WHERE e."id" = ${eventId}
      AND e."status" IN ('DRAFT', 'PUBLISHED', 'REGISTRATION_CLOSED', 'IN_PROGRESS') AND NOT EXISTS (SELECT 1 FROM "Budget" b WHERE b."eventId" = e."id")`,
  },
  { code: "BUDGET_TO_SEND", roles: organizers, count: (eventId) => latestBudget(eventId, Prisma.sql`'DRAFT'`) },
  { code: "BUDGET_TO_CORRECT", roles: organizers, count: (eventId) => latestBudget(eventId, Prisma.sql`'REVISED'`) },
  {
    code: "FUNDING_REQUESTS_TO_CORRECT", roles: organizers,
    count: (eventId, userId) => Prisma.sql`SELECT COUNT(*) FROM "BudgetRequest" WHERE "eventId" = ${eventId} AND "requestedById" = ${userId} AND "state" = 'RETURNED'`,
  },
  {
    code: "EXPENSE_REQUESTS_TO_CORRECT", roles: organizers,
    count: (eventId, userId) => Prisma.sql`SELECT COUNT(*) FROM "ExpenseRequest" WHERE "eventId" = ${eventId} AND "requestedById" = ${userId} AND "state" = 'RETURNED'`,
  },
  {
    code: "INCOME_TO_CONFIRM", roles: [FINANCIAL_CONTROLLER],
    count: (eventId) => Prisma.sql`SELECT COUNT(*) FROM "IncomeRecord" WHERE "eventId" = ${eventId} AND "state" = 'RECORDED'`,
  },
  {
    code: "EXPENSES_TO_RECORD", roles: [FINANCIAL_CONTROLLER],
    count: (eventId) => Prisma.sql`SELECT COUNT(*) FROM "ExpenseRequest" q WHERE q."eventId" = ${eventId} AND q."state" = 'APPROVED'
      AND NOT EXISTS (SELECT 1 FROM "ExpenseRecord" x WHERE x."expenseRequestId" = q."id" AND x."state" <> 'VOIDED')`,
  },
  {
    code: "EXPENSES_TO_SETTLE", roles: [FINANCIAL_CONTROLLER],
    count: (eventId) => Prisma.sql`SELECT COUNT(*) FROM "ExpenseRecord" WHERE "eventId" = ${eventId} AND "state" = 'RECORDED'`,
  },
  { code: "REPORT_TO_MAKE", roles: [FINANCIAL_CONTROLLER], count: (eventId) => reportStep(eventId, Prisma.sql`(latest."id" IS NULL OR latest."isStale")`) },
  { code: "REPORT_TO_REVIEW", roles: [FINANCIAL_CONTROLLER], count: (eventId) => reportStep(eventId, Prisma.sql`latest."status" = 'DRAFT' AND NOT latest."isStale"`) },
  { code: "REPORT_TO_FINALIZE", roles: [ORGANIZATIONAL_APPROVER], count: (eventId) => reportStep(eventId, Prisma.sql`latest."status" = 'REVIEWED' AND NOT latest."isStale"`) },
  {
    code: "REPORT_TO_PUBLISH", roles: [ORGANIZATIONAL_APPROVER],
    count: (eventId) => reportStep(eventId, Prisma.sql`latest."status" = 'FINALIZED' AND NOT latest."isStale"
      AND NOT EXISTS (SELECT 1 FROM "PublicSummarySnapshot" s WHERE s."reconciliationReportId" = latest."id")`),
  },
];

type MoneyRow = { budget: Prisma.Decimal | null; income: Prisma.Decimal; spent: Prisma.Decimal; committed: Prisma.Decimal };

export const eventWorkRepository = {
  /**
   * The event's money right now, counted like the closing report: confirmed income and settled expenses.
   * `committed` is approved or written down, but not paid out yet.
   */
  async readMoney(eventId: string, db: DbClient = prisma) {
    const [row] = await db.$queryRaw<MoneyRow[]>(Prisma.sql`SELECT
      (SELECT "totalAmount" FROM "Budget" WHERE "eventId" = ${eventId} AND "isActive" LIMIT 1) AS "budget",
      COALESCE((SELECT SUM(p."amount") FROM "PaymentProof" p JOIN "Registration" r ON r."id" = p."registrationId"
        WHERE r."eventId" = ${eventId} AND p."state" = 'VERIFIED'), 0)
        + COALESCE((SELECT SUM("amount") FROM "IncomeRecord" WHERE "eventId" = ${eventId} AND "state" = 'VERIFIED'), 0) AS "income",
      COALESCE((SELECT SUM("amount") FROM "ExpenseRecord" WHERE "eventId" = ${eventId} AND "state" = 'SETTLED'), 0) AS "spent",
      COALESCE((SELECT SUM("amount") FROM "ExpenseRecord" WHERE "eventId" = ${eventId} AND "state" = 'RECORDED'), 0)
        + COALESCE((SELECT SUM(q."amount") FROM "ExpenseRequest" q WHERE q."eventId" = ${eventId} AND q."state" = 'APPROVED'
          AND NOT EXISTS (SELECT 1 FROM "ExpenseRecord" x WHERE x."expenseRequestId" = q."id" AND x."state" <> 'VOIDED')), 0) AS "committed"`);
    return {
      budget: row?.budget?.toFixed(2) ?? null,
      income: row?.income.toFixed(2) ?? "0.00",
      spent: row?.spent.toFixed(2) ?? "0.00",
      committed: row?.committed.toFixed(2) ?? "0.00",
    };
  },

  /** One query for all counts the reader's roles allow; steps with nothing to do are left out. */
  async listTasks(eventId: string, userId: string, roles: RoleCode[], db: DbClient = prisma) {
    const allowed = tasks.filter((task) => task.roles.some((role) => roles.includes(role)));
    if (allowed.length === 0) return [];
    const rows = await db.$queryRaw<Array<{ code: EventTaskCode; count: bigint }>>(
      Prisma.join(allowed.map((task) => Prisma.sql`SELECT ${task.code} AS "code", (${task.count(eventId, userId)}) AS "count"`), " UNION ALL "),
    );
    return rows
      .map((row) => ({ code: row.code, count: Number(row.count) }))
      .filter((row) => row.count > 0)
      .sort((a, b) => eventTaskCodes.indexOf(a.code) - eventTaskCodes.indexOf(b.code));
  },
};
