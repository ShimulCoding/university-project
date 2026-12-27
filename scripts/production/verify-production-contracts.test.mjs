// Static contracts for the single-server production setup.
// Run: node --test scripts/production/
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

// ---- Compose stack (Task 5) -------------------------------------------------
import { spawnSync } from "node:child_process";

/** Parsed `docker compose config` of the production stack, rendered with env.example. */
export function composeConfig() {
  const args = ["compose", "-f", "infra/production/compose.yaml", "--env-file", "infra/production/env.example", "config", "--format", "json"];
  // Rendering needs only the docker CLI, not a running daemon. On Windows it lives in WSL.
  const result = process.platform === "win32"
    ? spawnSync("wsl.exe", ["-d", process.env.MU_WSL_DISTRO ?? "Ubuntu-24.04", "--cd", root, "--exec", "/usr/bin/docker", ...args], { encoding: "utf8" })
    : spawnSync("docker", args, { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, `docker compose config failed: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

let cachedCompose;
const compose = () => (cachedCompose ??= composeConfig());
const MiB = 1024 * 1024;
const environmentOf = (service) => compose().services[service].environment ?? {};

test("only caddy publishes ports", () => {
  for (const [name, service] of Object.entries(compose().services)) {
    if (name === "caddy") continue;
    assert.equal(service.ports, undefined, `${name} must not publish ports`);
  }
  const published = compose().services.caddy.ports.map((port) => `${port.published}:${port.target}`).sort();
  assert.deepEqual(published, ["443:443", "80:80"]);
});

test("memory limits match budget", () => {
  const budget = { db: 768, clamav: 1536, backend: 512, frontend: 384, caddy: 64 };
  for (const [name, mib] of Object.entries(budget)) {
    assert.equal(Number(compose().services[name].mem_limit), mib * MiB, `${name} memory limit`);
  }
});

test("backend production settings", () => {
  const env = environmentOf("backend");
  assert.equal(env.NODE_ENV, "production");
  assert.equal(env.TRUST_PROXY_HOPS, "1");
  assert.equal(env.CLAMD_HOST, "clamav");
  assert.equal(new URL(env.DATABASE_URL).username, "mu_runtime");
  assert.equal(env.QUOTA_STORE, undefined);
  assert.ok(!Object.keys(compose().services).some((name) => /redis|valkey/i.test(name)));
});

test("restart policies", () => {
  for (const name of ["caddy", "frontend", "backend", "db", "clamav"]) {
    assert.equal(compose().services[name].restart, "unless-stopped", `${name} restarts`);
  }
});

test("startup order", () => {
  const depends = compose().services.backend.depends_on;
  assert.equal(depends.db.condition, "service_healthy");
  assert.equal(depends.clamav.condition, "service_healthy");
});

test("caddy routes", () => {
  const caddyfile = read("infra/production/Caddyfile");
  assert.match(caddyfile, /path \/api\/\* \/health\b/);
  assert.match(caddyfile, /reverse_proxy backend:4000/);
  assert.match(caddyfile, /reverse_proxy frontend:3000/);
  assert.doesNotMatch(caddyfile, /trusted_proxies/, "never trust client-supplied X-Forwarded-For");
});

// ---- Backup failure alert (review finding #3) --------------------------------
test("a failed backup triggers the alert unit", () => {
  const service = read("infra/production/backup/mu-backup.service");
  assert.match(service, /^OnFailure=mu-backup-failed\.service$/m);
  const failed = read("infra/production/backup/mu-backup-failed.service");
  assert.match(failed, /^ExecStart=\/bin\/sh \/opt\/mu\/infra\/production\/notify\.sh .*backup failed/im);
});

test("notify.sh fails loudly without a reachable alert URL", () => {
  const dir = mkdtempSync(join(tmpdir(), "mu-notify-"));
  const missing = join(dir, "missing.env"); writeFileSync(missing, "SITE_ADDRESS=x\n");
  const unreachable = join(dir, "unreachable.env"); writeFileSync(unreachable, "ALERT_URL=http://127.0.0.1:9/never\n");
  for (const file of [missing, unreachable]) {
    const result = spawnSync("sh", [root + "infra/production/notify.sh", "test alert"], { env: { ...process.env, ENV_FILE: file }, encoding: "utf8" });
    assert.equal(result.status, 1, `${file}: ${result.stdout}${result.stderr}`);
  }
});

test("every service rotates its logs (disk must not fill)", () => {
  for (const [name, service] of Object.entries(compose().services)) {
    assert.equal(service.logging?.driver, "json-file", `${name} log driver`);
    assert.equal(service.logging?.options?.["max-size"], "10m", `${name} max-size`);
    assert.equal(service.logging?.options?.["max-file"], "5", `${name} max-file`);
  }
});

test("ClamAV never holds a second copy of the signatures in memory", () => {
  // Measured 2026-12-27 on a loaded scanner (945 MiB): when freshclam test-loads a
  // new daily database the container needs 1592 MiB, more than its 1536 MiB limit.
  // Without the test load the daily update stays at 949 MiB. Downloads are still
  // checked against ClamAV's digital signature.
  assert.equal(environmentOf("clamav").CLAMD_CONF_ConcurrentDatabaseReload, "no");
  assert.equal(environmentOf("clamav").FRESHCLAM_CONF_TestDatabases, "no");
});

test("pages and API send HSTS exactly once, from Caddy", () => {
  assert.match(read("infra/production/Caddyfile"), /^\theader >Strict-Transport-Security "max-age=31536000"$/m);
});

test("database passwords are not in the db container's environment", () => {
  const db = compose().services.db;
  assert.equal(db.environment.POSTGRES_PASSWORD, undefined);
  assert.equal(db.environment.MIGRATOR_DB_PASSWORD, undefined);
  assert.equal(db.environment.POSTGRES_PASSWORD_FILE, "/run/secrets/admin_db_password");
  assert.deepEqual(db.secrets.map((secret) => secret.source).sort(), ["admin_db_password", "migrator_db_password"]);
  assert.doesNotMatch(read("infra/production/db-init/01-roles.sh"), /-v \w*password=/, "no password in psql arguments");
});

test("the first admin's password is read exactly as typed", () => {
  const reads = read("infra/production/create-first-admin.sh").match(/^.*read -r PASSWORD2?\b.*$/gm) ?? [];
  assert.equal(reads.length, 2);
  for (const line of reads) assert.match(line, /IFS= read -r PASSWORD/);
});

test("operator scripts never point at a developer's machine", () => {
  const files = readdirSync(root + "scripts/production", { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  for (const file of files) {
    const text = readFileSync(join(file.parentPath, file.name), "utf8");
    assert.doesNotMatch(text, /\/mnt\/[a-z]\/|\.super[p]owers/, `${file.name} contains a local path`);
  }
});
