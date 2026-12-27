// Fails when a package used by the live app has a known vulnerability that has
// not been reviewed. Reviewed exceptions are listed here with the reason.
//   node scripts/audit-production.mjs            (runs npm audit)
//   node scripts/audit-production.mjs report.json (reads a saved npm audit report)
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const accepted = {
  "GHSA-7589-6fvf-x4pw": "effect, only inside the Prisma 6 command line tool. It is not in the runtime image and reads only this repository's own schema. Goes away with the Prisma 8 upgrade.",
};

/** Returns the advisories in an npm audit report that nobody has reviewed. */
export function unreviewed(report, exceptions = accepted) {
  if (!report?.vulnerabilities) throw new Error("npm audit did not return a report");
  const found = new Map();
  for (const [name, entry] of Object.entries(report.vulnerabilities)) {
    for (const via of entry.via) {
      if (typeof via !== "object") continue; // affected only through another listed package
      const id = via.url?.split("/").pop() ?? String(via.source);
      if (!Object.hasOwn(exceptions, id)) found.set(id, { id, package: name, severity: via.severity, title: via.title, url: via.url });
    }
  }
  return [...found.values()];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = process.argv[2] ? readFileSync(process.argv[2], "utf8")
    : spawnSync("npm audit --omit=dev --package-lock-only --json", { encoding: "utf8", shell: true, maxBuffer: 64 * 1024 * 1024 }).stdout;
  const open = unreviewed(JSON.parse(text));
  for (const item of open) console.log(`${item.severity}: ${item.package}: ${item.title} ${item.url}`);
  console.log(open.length ? `Production audit FAILED: ${open.length} unreviewed advisories.` : `Production audit passed (${Object.keys(accepted).length} reviewed exception).`);
  process.exit(open.length ? 1 : 0);
}
