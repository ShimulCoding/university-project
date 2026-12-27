// Run inside the backend container (see infra/production/restore-admin-access.sh):
//   RESTORE_ADMIN_EMAIL in the environment. Prints a password link and a code, once.
import { prisma } from "../config/prisma";
import { restoreAdminAccess, RestoreRefused } from "./restore-admin-access";

const until = (date: Date) => `${date.toLocaleString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" })} Bangladesh time`;

async function main() {
  const result = await restoreAdminAccess(process.env.RESTORE_ADMIN_EMAIL ?? "");
  console.log("Access restored. The old authenticator and every open sign-in stopped working.");
  console.log(`1. Choose a new password: ${result.link}`);
  console.log(`   (works once, until ${until(result.expiresAt)})`);
  console.log(`2. Sign in as System Admin and type this setup code: ${result.code}`);
  console.log(`   (works once, until ${until(result.codeExpiresAt)})`);
  console.log("Neither is shown again. Keep them private until you have used them.");
}

void main()
  .catch((error: unknown) => {
    console.error(`Access not restored: ${error instanceof RestoreRefused ? error.message : "Unexpected failure; details suppressed."}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
