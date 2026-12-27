// COUNT students sign up, then all register for one event at the same moment.
// CAPACITY_EVENT (capacity 10): exactly 10 succeed, the rest get "capacity reached".
// OPEN_EVENT (no limit): every registration succeeds. Fake data, private network.
//   docker run --rm --network <project>_private -e SITE=<domain> -e CAPACITY_EVENT=<id> -e OPEN_EVENT=<id> \
//     -v "$PWD/scripts/production:/s:ro" mu-backend:launch /s/concurrent-registrations.mjs
const COUNT = Number(process.env.COUNT || 30);
const CAPACITY = Number(process.env.CAPACITY || 10);
const BASE = process.env.BASE_URL || "http://backend:4000/api";
const { SITE, CAPACITY_EVENT, OPEN_EVENT } = process.env;
if (!SITE || !CAPACITY_EVENT || !OPEN_EVENT) throw new Error("SITE, CAPACITY_EVENT and OPEN_EVENT are required");
const run = Date.now().toString(36);
const ip = (i) => `10.79.${(i >> 8) & 255}.${i & 255}`;

function cookies(response) {
  return response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
}

async function signUp(i) {
  const studentId = `G${run}-${i}`.slice(0, 30);
  const response = await fetch(`${BASE}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: `https://${SITE}`, "X-Forwarded-For": ip(i) },
    body: JSON.stringify({ fullName: `Rush Registrant ${i}`, studentId, batch: "60", department: "CSE", section: "A",
      email: `registrant-${run}-${i}@example.test`, password: `Registrant-pass-${run}-${i}` }),
  });
  if (response.status !== 201) throw new Error(`sign-up ${i} failed: ${response.status}`);
  return { i, studentId, cookie: cookies(response) };
}

async function registerAll(students, eventId) {
  return Promise.all(students.map(async ({ i, studentId, cookie }) => {
    const response = await fetch(`${BASE}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: `https://${SITE}`, "X-Forwarded-For": ip(i), Cookie: cookie },
      body: JSON.stringify({ eventId, studentId }),
    });
    const body = await response.json().catch(() => ({}));
    return { status: response.status, message: String(body.message || "") };
  }));
}

const students = [];
for (let i = 0; i < COUNT; i += 10) students.push(...await Promise.all(Array.from({ length: Math.min(10, COUNT - i) }, (_, k) => signUp(i + k))));

let ok = true;
const capped = await registerAll(students, CAPACITY_EVENT);
const accepted = capped.filter((r) => r.status === 201).length;
const full = capped.filter((r) => r.status === 409 && /capacity/i.test(r.message)).length;
const other = capped.filter((r) => r.status !== 201 && !(r.status === 409 && /capacity/i.test(r.message)));
console.log(`capacity ${CAPACITY}: ${accepted} accepted, ${full} told capacity reached, ${other.length} other`);
for (const r of other) console.log(`  other: ${r.status} ${r.message}`);
if (accepted !== CAPACITY || full !== COUNT - CAPACITY) ok = false;

const open = await registerAll(students, OPEN_EVENT);
const openFailed = open.filter((r) => r.status !== 201);
console.log(`no limit: ${COUNT - openFailed.length}/${COUNT} accepted`);
for (const r of openFailed) console.log(`  failed: ${r.status} ${r.message}`);
if (openFailed.length) ok = false;

process.exit(ok ? 0 : 1);
