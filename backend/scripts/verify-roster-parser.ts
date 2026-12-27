// Pure checks of how a pasted or uploaded student list is read. No database.
// Run: npm run verify:roster-parser --workspace backend
import assert from "node:assert/strict";
import { parseRoster } from "../src/modules/student-roster/roster-parser";

let checks = 0;
function check(name: string, action: () => void) { try { action(); checks++; } catch (error) { console.error(`FAILED: ${name}`); throw error; } }
const rows = (text: string) => { const result = parseRoster(text); assert.deepEqual(result.problems, []); return result.rows; };
const problems = (text: string) => parseRoster(text).problems;

check("reads ID and email, normalizes the email", () => assert.deepEqual(rows("231-115-001,Ada@Student.EDU\n231-115-002 , b@student.edu "), [
  { studentId: "231-115-001", email: "ada@student.edu" }, { studentId: "231-115-002", email: "b@student.edu" }]));
check("accepts Excel paste (tabs), semicolons, quotes, Windows line ends and a byte-order mark", () => assert.deepEqual(
  rows("\uFEFF231-115-001\ta@x.edu\r\n\"231-115-002\";\"b@x.edu\"\r\n"), [{ studentId: "231-115-001", email: "a@x.edu" }, { studentId: "231-115-002", email: "b@x.edu" }]));
check("skips a header row and blank lines", () => assert.equal(rows("Student ID,Email\n\n231-115-001,a@x.edu\n\n").length, 1));
check("finds the email in any later column", () => assert.deepEqual(rows("231-115-001,Rahim Uddin,60th,a@x.edu"), [{ studentId: "231-115-001", email: "a@x.edu" }]));
check("an ID without an email is allowed", () => assert.deepEqual(rows("231-115-001"), [{ studentId: "231-115-001", email: null }]));
check("the same line twice counts once", () => assert.equal(rows("231-115-001,a@x.edu\n231-115-001,A@x.edu").length, 1));
check("the same ID with two emails is a problem", () => assert.deepEqual(problems("231-115-001,a@x.edu\n231-115-001,b@x.edu").map((p) => p.line), [2]));
check("one email for two IDs is a problem", () => assert.deepEqual(problems("231-115-001,a@x.edu\n231-115-002,a@x.edu").map((p) => p.line), [2]));
check("bad IDs and emails are reported by line", () => assert.deepEqual(problems("231-115-001,a@x.edu\n1,b@x.edu\n231 115 003,c@x.edu\n231-115-004,not@an@email").map((p) => p.line), [2, 3, 4]));
check("an ID column that is missing is reported, not skipped as a header twice", () => assert.deepEqual(problems("Student ID,Email\nRahim,a@x.edu").map((p) => p.line), [2]));
check("an empty list is a problem", () => { assert.equal(problems("").length, 1); assert.equal(problems("Student ID,Email\n").length, 1); });
check("a list that is far too long is refused", () => assert.equal(problems(Array.from({ length: 20_001 }, (_, i) => `ID-${i}`).join("\n")).length, 1));
console.log(`Roster parser verification passed (${checks} checks).`);
