import { z } from "zod";

import { normalizeEmail } from "../../utils/normalize-email";

export type RosterRow = { studentId: string; email: string | null };
export type RosterProblem = { line: number; message: string };

export const maxRosterRows = 20_000;
const studentIdPattern = /^[A-Za-z0-9][A-Za-z0-9._/-]{2,29}$/;
const emailSchema = z.string().email().max(255);

/**
 * Reads a list pasted from a spreadsheet or uploaded as CSV: one student per
 * line, Student ID first, the email in any later column. Commas, semicolons and
 * tabs all separate columns, and a header row is skipped. Problems are reported
 * by line number, so the list can be corrected before anything is imported.
 */
export function parseRoster(text: string): { rows: RosterRow[]; problems: RosterProblem[] } {
  const rows = new Map<string, RosterRow>();
  const emailOwner = new Map<string, string>();
  const problems: RosterProblem[] = [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  if (lines.filter((line) => line.trim()).length > maxRosterRows + 1) {
    return { rows: [], problems: [{ line: maxRosterRows + 2, message: `the list is longer than ${maxRosterRows} students` }] };
  }

  let first = true;
  lines.forEach((raw, index) => {
    if (!raw.trim()) return;
    const line = index + 1;
    const cells = raw.split(/[\t,;]/).map((cell) => cell.trim().replace(/^"(.*)"$/, "$1").trim());
    const studentId = cells[0] ?? "";
    const emailCell = cells.slice(1).find((cell) => cell.includes("@"));
    const isHeader = first && !/\d/.test(studentId) && !emailCell;
    first = false;
    if (isHeader) return;

    if (!studentIdPattern.test(studentId) || !/\d/.test(studentId)) {
      problems.push({ line, message: "the first column is not a Student ID" });
      return;
    }
    const email = emailCell ? normalizeEmail(emailCell) : null;
    if (email && !emailSchema.safeParse(email).success) {
      problems.push({ line, message: "the email address is not valid" });
      return;
    }
    const existing = rows.get(studentId);
    if (existing) {
      if (existing.email !== email) problems.push({ line, message: "this Student ID is already on the list with a different email" });
      return;
    }
    if (email && emailOwner.has(email)) {
      problems.push({ line, message: "this email already belongs to another Student ID on the list" });
      return;
    }
    rows.set(studentId, { studentId, email });
    if (email) emailOwner.set(email, studentId);
  });

  // The header row may have hidden one student too many from the check above.
  if (rows.size > maxRosterRows) problems.push({ line: lines.length, message: `the list is longer than ${maxRosterRows} students` });
  if (!rows.size && !problems.length) problems.push({ line: 1, message: "the list has no students" });
  return { rows: [...rows.values()], problems };
}
