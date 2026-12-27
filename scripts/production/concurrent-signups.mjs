// Fires COUNT student sign-ups at the same moment, straight to the backend on the
// private network, each with its own X-Forwarded-For (what Caddy sends), and
// expects every one to succeed. Fake data only. Run inside the backend image:
//   docker run --rm --network <project>_private -e SITE=<domain> \
//     -v "$PWD/scripts/production:/s:ro" mu-backend:launch /s/concurrent-signups.mjs
const COUNT = Number(process.env.COUNT || 20);
const BASE = process.env.BASE_URL || "http://backend:4000/api";
const SITE = process.env.SITE;
if (!SITE) throw new Error("SITE is required");
const run = Date.now().toString(36);

const results = await Promise.all(Array.from({ length: COUNT }, async (_, i) => {
  const response = await fetch(`${BASE}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: `https://${SITE}`, "X-Forwarded-For": `10.77.${(i >> 8) & 255}.${i & 255}` },
    body: JSON.stringify({
      fullName: `Concurrent Student ${i}`, studentId: `C${run}-${i}`.slice(0, 30), batch: "60", department: "CSE", section: "A",
      email: `concurrent-${run}-${i}@example.test`, password: `Concurrent-pass-${run}-${i}`,
    }),
  });
  let message = "";
  if (!response.ok) message = String((await response.json().catch(() => ({}))).message || "").slice(0, 100);
  return { status: response.status, message };
}));

// Same Student ID at the same instant: unique rules must let exactly one through.
const twin = await Promise.all([0, 1].map((k) => fetch(`${BASE}/auth/register`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: `https://${SITE}`, "X-Forwarded-For": `10.78.0.${k}` },
  body: JSON.stringify({ fullName: `Twin ${k}`, studentId: `T${run}`.slice(0, 30), batch: "60", department: "CSE", section: "A",
    email: `twin-${run}-${k}@example.test`, password: `Twin-pass-${run}-${k}` }),
}).then((r) => r.status)));
const twinOk = twin.filter((status) => status === 201).length === 1 && twin.filter((status) => status === 409).length === 1;
console.log(`duplicate Student ID at the same instant: ${twin.join(",")} (${twinOk ? "one accepted, one refused" : "WRONG"})`);

const failed = results.filter((result) => result.status !== 201 && result.status !== 200);
for (const failure of failed) console.log(`sign-up failed: ${failure.status} ${failure.message}`);
console.log(`${COUNT - failed.length}/${COUNT} simultaneous sign-ups succeeded`);
process.exit(failed.length || !twinOk ? 1 : 0);
