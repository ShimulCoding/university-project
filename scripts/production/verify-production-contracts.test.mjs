// Static contracts for the single-server production setup.
// Run: node --test scripts/production/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (relative) => readFileSync(root + relative, "utf8");

/** Returns the text of one named stage (`FROM ... AS <name>`) of a Dockerfile. */
function stage(dockerfile, name) {
  const stages = dockerfile.split(/^(?=FROM\s)/m);
  const found = stages.find((block) => new RegExp(`^FROM\\s+\\S+\\s+AS\\s+${name}\\s*$`, "im").test(block.split("\n")[0]));
  assert.ok(found, `stage ${name} exists`);
  return found;
}

test("backend image has no redis or quota draft", () => {
  const text = read("infra/production/backend.Dockerfile");
  assert.doesNotMatch(text, /redis/i);
  assert.doesNotMatch(text, /third_party\/licenses\/redis/);
  assert.doesNotMatch(text, /verify-backend-build-contracts/);
});

test("backend runtime runs as non-root", () => {
  const runtime = stage(read("infra/production/backend.Dockerfile"), "runtime");
  const users = runtime.match(/^USER\s+\S+\s*$/gm) ?? [];
  assert.equal(users.at(-1)?.trim(), "USER 10001:10001", "last USER of the runtime stage is the unprivileged account");
});

test("migrator target exists and only migrates", () => {
  const migrator = stage(read("infra/production/backend.Dockerfile"), "migrator");
  const entrypoint = migrator.match(/^ENTRYPOINT\s+(\[.*\])\s*$/m);
  assert.ok(entrypoint, "migrator has an exec-form ENTRYPOINT");
  const argv = JSON.parse(entrypoint[1]);
  assert.ok(argv.includes("migrate") && argv.includes("deploy"), "runs prisma migrate deploy");
  assert.ok(!argv.some((part) => /seed|push|reset/.test(part)), "never seeds, pushes or resets");
  assert.doesNotMatch(migrator, /backend\/src|prisma\/seed/);
});

test("production infra files use LF line endings", async () => {
  const { readdirSync } = await import("node:fs");
  const files = readdirSync(root + "infra/production", { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath ?? entry.path}/${entry.name}`);
  assert.ok(files.length > 0);
  for (const file of files) assert.ok(!readFileSync(file, "utf8").includes("\r"), `${file} has CRLF line endings`);
});

test("frontend uses standalone output", () => {
  assert.match(read("frontend/next.config.ts"), /output:\s*"standalone"/);
});

test("frontend image is non-root and has no dev server", () => {
  const text = read("infra/production/frontend.Dockerfile");
  const users = text.match(/^USER\s+\S+\s*$/gm) ?? [];
  assert.ok(users.length > 0, "sets a USER");
  assert.doesNotMatch(users.at(-1), /^USER\s+(0|root)(:\S+)?\s*$/, "final USER is not root");
  assert.doesNotMatch(text, /next dev/);
});

test("frontend API URL is a build argument", () => {
  const text = read("infra/production/frontend.Dockerfile");
  assert.match(text, /^ARG NEXT_PUBLIC_API_BASE_URL\s*$/m, "declared with no default");
  assert.doesNotMatch(text, /^ARG NEXT_PUBLIC_API_BASE_URL=/m);
});
