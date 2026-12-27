// Run: node --test "scripts/production/*.test.mjs"
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../infra/production/check-env.sh", import.meta.url));
const hex = (n) => "a1b2c3d4".repeat(n).slice(0, n);
const valid = {
  SITE_ADDRESS: "events.example-university.org",
  ADMIN_DB_PASSWORD: hex(64), MIGRATOR_DB_PASSWORD: hex(63) + "m", RUNTIME_DB_PASSWORD: hex(63) + "r",
  JWT_ACCESS_SECRET: hex(64), JWT_REFRESH_SECRET: hex(64) + "b",
  MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  SMTP_HOST: "smtp.provider.example", SMTP_PORT: "587", SMTP_SECURE: "false", SMTP_USER: "apikey", SMTP_PASS: "smtp-secret-value",
  SMTP_FROM: "\"MU CSE Transparency <noreply@example-university.org>\"",
  BACKUP_AGE_RECIPIENT: "age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p",
  BACKUP_REMOTE: "offsite:mu-backups/mu", ALERT_URL: "https://alerts.example.net/ping/abc",
};

function run(overrides) {
  const dir = mkdtempSync(join(tmpdir(), "mu-env-"));
  const file = join(dir, "env");
  writeFileSync(file, Object.entries({ ...valid, ...overrides }).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
  return spawnSync("sh", [script], { env: { ...process.env, ENV_FILE: file }, encoding: "utf8" });
}

test("accepts a complete, valid settings file", () => {
  const result = run({});
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test("rejects database passwords that break the database URL", () => {
  for (const bad of ["abc/defghijklmnopqrstuvwxyz0123", "abc+def=ghi@jklmnopqrstuvwxyz01", "short"]) {
    const result = run({ RUNTIME_DB_PASSWORD: bad });
    assert.equal(result.status, 1);
    assert.match(result.stdout + result.stderr, /RUNTIME_DB_PASSWORD/);
    assert.ok(!(result.stdout + result.stderr).includes(bad), "never prints the value");
  }
});

test("rejects placeholders from env.example", () => {
  for (const [key, value] of [["JWT_ACCESS_SECRET", "replace-me"], ["ADMIN_DB_PASSWORD", "replace-with-generated-secret"], ["SITE_ADDRESS", "example.org"], ["BACKUP_AGE_RECIPIENT", "age1replace-with-owner-public-key"]]) {
    const result = run({ [key]: value });
    assert.equal(result.status, 1, `${key} placeholder accepted`);
    assert.match(result.stdout + result.stderr, new RegExp(key));
  }
});

test("rejects a malformed MFA key and short JWT secrets", () => {
  assert.equal(run({ MFA_ENCRYPTION_KEY: hex(64) }).status, 1);
  assert.equal(run({ JWT_REFRESH_SECRET: hex(20) }).status, 1);
});

test("checks the student email setting only when it is given", () => {
  for (const good of ["off", "payments", "all", ""]) assert.equal(run({ EMAIL_NOTIFICATIONS: good }).status, 0, good);
  assert.equal(run({ EMAIL_NOTIFICATIONS: "yes" }).status, 1);
});

test("rejects identical database passwords and missing settings", () => {
  assert.equal(run({ RUNTIME_DB_PASSWORD: valid.ADMIN_DB_PASSWORD }).status, 1);
  assert.equal(run({ ALERT_URL: "" }).status, 1);
});
