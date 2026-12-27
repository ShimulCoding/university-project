import type { ZodError } from "zod";

type Issue = ZodError["issues"][number];

const count = (amount: number | bigint, one: string, many: string) => `${amount} ${Number(amount) === 1 ? one : many}`;

/** Zod's own texts start like this. Anything else was written for the person reading it. */
const isDefaultText = (message: string) => /^(Invalid |Too small|Too big|Unrecognized )/.test(message);

function explain(issue: Issue): string {
  switch (issue.code) {
    case "too_small":
      if (issue.origin === "string") return Number(issue.minimum) <= 1 ? "is missing" : `needs at least ${count(issue.minimum, "character", "characters")}`;
      if (issue.origin === "array") return `needs at least ${count(issue.minimum, "entry", "entries")}`;
      return `must be ${issue.inclusive === false ? "more than" : "at least"} ${issue.minimum}`;
    case "too_big":
      if (issue.origin === "string") return `can have at most ${count(issue.maximum, "character", "characters")}`;
      if (issue.origin === "array") return `can have at most ${count(issue.maximum, "entry", "entries")}`;
      return `must be ${issue.inclusive === false ? "less than" : "at most"} ${issue.maximum}`;
    case "invalid_type":
      return /received undefined/.test(issue.message) ? "is missing" : "has a value that is not accepted";
    case "invalid_format":
      return issue.format === "email" ? "is not a complete email address" : "is not written in the right form";
    default:
      return "has a value that is not accepted";
  }
}

/** "registrationFee" becomes "Registration fee". */
const label = (field: string) => field.replace(/Id$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/^./, (letter) => letter.toUpperCase());

/** Which fields are wrong, by name, in words a person can act on. */
export function validationIssues(error: ZodError) {
  const formErrors: string[] = [];
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    // The first step only says where in the request it was: body, query or params.
    const path = issue.path.slice(1);
    const field = path.filter((step) => typeof step === "string").at(-1);
    if (field === undefined) {
      formErrors.push(isDefaultText(issue.message) ? "Something in this form is missing or not accepted." : issue.message);
      continue;
    }
    const row = path.filter((step) => typeof step === "number").at(-1);
    const name = label(String(field)) + (typeof row === "number" ? ` in line ${row + 1}` : "");
    const key = String(path[0]);
    (fieldErrors[key] ??= []).push(isDefaultText(issue.message) ? `${name} ${explain(issue)}.` : issue.message);
  }
  return { formErrors, fieldErrors };
}
