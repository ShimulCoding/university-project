// Run: node --test "infra/production/backup/*.test.mjs"
import assert from "node:assert/strict";
import { test } from "node:test";
import { selectExpired } from "./retention.mjs";

const DAY = 86_400_000;
const now = new Date("2026-12-12T03:00:00Z"); // a Saturday, ISO week 2026-W50
const name = (daysAgo) => `mu-${new Date(now.getTime() - daysAgo * DAY).toISOString().slice(0, 10)}.tar.age`;
const daily = (count) => Array.from({ length: count }, (_, i) => name(i));

test("keeps 14 newest dailies", () => {
  assert.deepEqual(selectExpired(daily(14), now), []);
});

test("keeps one per week for 8 weeks", () => {
  const names = daily(70);
  const kept = new Set(names.filter((n) => !selectExpired(names, now).includes(n)));
  for (let i = 0; i < 14; i++) assert.ok(kept.has(name(i)), `daily ${i} kept`);
  // Newest backup of each earlier ISO week is the Sunday (6 days after that week's Monday).
  // 2026-12-06 is the Sunday of W49; weeks W43..W48 end on the Sundays before it.
  for (const sunday of ["2026-12-06", "2026-11-29", "2026-11-22", "2026-11-15", "2026-11-08", "2026-11-01", "2026-10-25"]) {
    assert.ok(kept.has(`mu-${sunday}.tar.age`), `weekly ${sunday} kept`);
  }
  assert.ok(!kept.has("mu-2026-10-18.tar.age"), "nine weeks back expires");
  assert.equal(kept.size, 14 + 5, "14 dailies plus five weekly-only backups (W49 and W48 Sundays are already dailies)");
});

test("returns older files", () => {
  const names = [...daily(14), name(100)];
  assert.deepEqual(selectExpired(names, now), [name(100)]);
});

test("ignores unrelated names", () => {
  const names = [...daily(3), "notes.txt", "mu-2026-13-45.tar.age", "other-2025-01-01.tar.age", "mu-2025-01-01.tar"];
  assert.deepEqual(selectExpired(names, now), []);
});

test("empty list returns empty", () => {
  assert.deepEqual(selectExpired([], now), []);
});
