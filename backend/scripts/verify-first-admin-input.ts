// Pure checks of the first-admin operator input rules. No database, ORM or dotenv.
// Run: npm run verify:first-admin-input --workspace backend
import assert from "node:assert/strict";
import { firstAdminInput } from "../src/operator/first-admin-policy";

const strong = "correct-horse-battery-staple-42";
let checks = 0;
function check(name: string, action: () => void) { action(); checks++; void name; }

check("accepts valid input and normalizes email", () => {
  const input = firstAdminInput({ FIRST_ADMIN_FULL_NAME: "  Ada Admin ", FIRST_ADMIN_EMAIL: " Ada@Example.ORG " }, strong);
  assert.deepEqual(input, { fullName: "Ada Admin", email: "ada@example.org", password: strong });
});

check("rejects short passwords", () => {
  assert.throws(() => firstAdminInput({ FIRST_ADMIN_FULL_NAME: "Ada Admin", FIRST_ADMIN_EMAIL: "ada@example.org" }, "short-pass-1"));
});

check("rejects template passwords", () => {
  for (const password of ["change-this-before-seeding", "replace-with-strong-password", "DemoPass123!"]) {
    assert.throws(() => firstAdminInput({ FIRST_ADMIN_FULL_NAME: "Ada Admin", FIRST_ADMIN_EMAIL: "ada@example.org" }, password));
  }
});

check("rejects passwords over 72 bytes", () => {
  assert.throws(() => firstAdminInput({ FIRST_ADMIN_FULL_NAME: "Ada Admin", FIRST_ADMIN_EMAIL: "ada@example.org" }, "x".repeat(73)));
});

check("rejects missing or invalid name and email", () => {
  assert.throws(() => firstAdminInput({ FIRST_ADMIN_EMAIL: "ada@example.org" }, strong));
  assert.throws(() => firstAdminInput({ FIRST_ADMIN_FULL_NAME: "A", FIRST_ADMIN_EMAIL: "ada@example.org" }, strong));
  assert.throws(() => firstAdminInput({ FIRST_ADMIN_FULL_NAME: "Ada Admin", FIRST_ADMIN_EMAIL: "not-an-email" }, strong));
});

check("error messages never contain the password", () => {
  const secretLike = "leaky-but-too-long-" + "y".repeat(60);
  try {
    firstAdminInput({ FIRST_ADMIN_FULL_NAME: "Ada Admin", FIRST_ADMIN_EMAIL: "ada@example.org" }, secretLike);
    assert.fail("expected rejection");
  } catch (error) {
    assert.ok(!String((error as Error).message).includes(secretLike));
    assert.ok(!JSON.stringify(error).includes(secretLike));
  }
});

console.log(`First admin input verification passed: ${checks} checks.`);
