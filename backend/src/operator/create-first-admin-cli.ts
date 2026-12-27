// One-time operator command for an empty production database. Run inside the
// backend container (see infra/production/create-first-admin.sh):
//   FIRST_ADMIN_FULL_NAME, FIRST_ADMIN_EMAIL in the environment; password as the
//   first line of stdin. Prints the one-use MFA enrollment code once; never the password.
import { prisma } from "../config/prisma";
import { createFirstAdmin, FirstAdminRefused } from "./create-first-admin";

async function readFirstLine(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8").split(/\r?\n/, 1)[0] ?? "";
}

async function main() {
  const result = await createFirstAdmin(process.env, await readFirstLine());
  console.log("First System Admin created.");
  console.log("Sign in with the System Admin sign-in, then set up MFA with this one-time code.");
  console.log(`Enrollment code: ${result.enrollmentCode}`);
  console.log(`Code expires: ${result.expiresAt.toISOString()} (usable once).`);
  console.log("This code is not shown again. Keep it private until you have used it.");
}

void main()
  .catch((error: unknown) => {
    const reason = error instanceof FirstAdminRefused ? error.message : "Unexpected failure; details suppressed.";
    console.error(`First admin not created: ${reason}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
