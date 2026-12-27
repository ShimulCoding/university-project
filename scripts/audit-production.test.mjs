import assert from "node:assert/strict";
import { test } from "node:test";
import { unreviewed } from "./audit-production.mjs";

const advisory = (id, severity = "high") => ({ source: 1, title: "t", url: `https://github.com/advisories/${id}`, severity });
test("a reviewed advisory and packages affected through it are accepted", () => {
  assert.deepEqual(unreviewed({ vulnerabilities: { effect: { via: [advisory("GHSA-7589-6fvf-x4pw")] }, prisma: { via: ["effect"] } } }), []);
});
test("any other advisory is reported, whatever its severity", () => {
  const open = unreviewed({ vulnerabilities: { next: { via: [advisory("GHSA-aaaa-bbbb-cccc", "low")] }, effect: { via: [advisory("GHSA-7589-6fvf-x4pw"), advisory("GHSA-new0-new0-new0")] } } });
  assert.deepEqual(open.map((item) => item.id).sort(), ["GHSA-aaaa-bbbb-cccc", "GHSA-new0-new0-new0"]);
});
test("a broken report is an error, not a pass", () => {
  assert.throws(() => unreviewed({ error: "registry unavailable" }));
});
