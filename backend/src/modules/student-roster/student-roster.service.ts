import type { AuthenticatedUser } from "../../types/auth";
import { AppError } from "../../utils/app-error";
import { governanceTransaction } from "../../utils/governance-transaction";
import type { AuditMetadata } from "../audit/types/audit.types";
import { auditService } from "../audit/services/audit.service";
import { parseRoster } from "./roster-parser";
import { studentRosterRepository } from "./student-roster.repository";

export type RosterImport = { text: string; mode: "add" | "replace" };

const reportedProblems = 5;

export const studentRosterService = {
  summary() {
    return studentRosterRepository.summary();
  },

  async importRoster(actor: AuthenticatedUser, input: RosterImport, auditMetadata?: AuditMetadata) {
    const { rows, problems } = parseRoster(input.text);
    if (problems.length) {
      const shown = problems.slice(0, reportedProblems).map((problem) => `line ${problem.line}: ${problem.message}`).join("; ");
      const rest = problems.length > reportedProblems ? `; and ${problems.length - reportedProblems} more` : "";
      throw new AppError(400, `Nothing was imported. Please correct ${shown}${rest}.`);
    }
    return governanceTransaction(async (tx) => {
      if (input.mode === "replace") await studentRosterRepository.removeAll(tx);
      await studentRosterRepository.upsertMany(rows, actor.id, tx);
      const summary = await studentRosterRepository.summary(tx);
      await auditService.record({
        actorId: actor.id, action: "students.roster.import", entityType: "StudentRoster", entityId: "current",
        summary: `${input.mode === "replace" ? "Replaced" : "Extended"} the student list; ${summary.entries} students can sign up.`,
        context: { mode: input.mode, imported: rows.length, entries: summary.entries, withoutEmail: summary.withoutEmail }, ...auditMetadata,
      }, tx);
      return summary;
    }, actor);
  },

  clear(actor: AuthenticatedUser, auditMetadata?: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const { count } = await studentRosterRepository.removeAll(tx);
      await auditService.record({
        actorId: actor.id, action: "students.roster.clear", entityType: "StudentRoster", entityId: "current",
        summary: "Stopped checking sign-ups against the student list.", context: { removed: count }, ...auditMetadata,
      }, tx);
      return studentRosterRepository.summary(tx);
    }, actor);
  },

  /**
   * While a list is in use, a new student account needs a listed Student ID and,
   * when the list has it, that student's own email. Because the account is then
   * tied to the real student's mailbox, "forgot password" always leads back to
   * them. The refusal is the same for every mismatch, so it cannot be used to
   * find out who is listed or which email belongs to an ID.
   */
  async assertMaySignUp(studentId: string, email: string) {
    if (!await studentRosterRepository.isInUse()) return;
    const entry = await studentRosterRepository.findActive(studentId);
    if (!entry || (entry.email && entry.email !== email)) {
      throw new AppError(400, "This Student ID and email do not match the department's student list. Enter the ID exactly as on your ID card and use the email address the department has for you. If it still fails, ask the event team.");
    }
  },
};
