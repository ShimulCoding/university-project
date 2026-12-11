// Registration-rush test: STUDENTS fake students each sign up, register for one
// open event and upload a ~300 KB payment proof (retrying after 10 s on the
// "uploads busy" 503, at most 5 times). Fake data only, never real accounts.
//
// Runs from a k6 container on the stack's private network straight to
// backend:4000. Each student sends a unique X-Forwarded-For, exactly what Caddy
// sends with TRUST_PROXY_HOPS=1, so every student is a separate address as on
// mobile data. No limit or application setting is changed.
//
// Env: EVENT_ID (required), STUDENTS (default 2000), BASE_URL
// (default http://backend:4000/api), SITE (Origin header host, required).
import http from "k6/http";
import exec from "k6/execution";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

const BASE = __ENV.BASE_URL || "http://backend:4000/api";
const EVENT_ID = __ENV.EVENT_ID;
const SITE = __ENV.SITE;
const STUDENTS = Number(__ENV.STUDENTS || 2000);
const RUN = __ENV.RUN_ID || `${Date.now().toString(36)}`;
if (!EVENT_ID || !SITE) throw new Error("EVENT_ID and SITE are required");

// Full rush: 10 journeys/s for 60 s (600 students), then the rest spread over 600 s.
// Small runs (dry runs) use a fixed number of iterations instead.
const spike = Math.min(600, STUDENTS);
const rest = Math.max(0, STUDENTS - spike);
export const options = {
  discardResponseBodies: false,
  scenarios: STUDENTS <= 50
    ? { dry: { executor: "shared-iterations", vus: 5, iterations: STUDENTS, maxDuration: "10m" } }
    : {
        spike: { executor: "constant-arrival-rate", rate: 10, timeUnit: "1s", duration: `${spike / 10}s`, preAllocatedVUs: 100, maxVUs: 400 },
        ...(rest > 0 ? { steady: { executor: "constant-arrival-rate", startTime: `${spike / 10}s`, rate: rest, timeUnit: "600s", duration: "600s", preAllocatedVUs: 50, maxVUs: 400 } } : {}),
      },
  thresholds: {
    "http_req_duration{step:register}": ["p(95)<1000"],
    "http_req_duration{step:registration}": ["p(95)<1000"],
    upload_retry_success: ["rate>0.99"],
    unexpected_errors: ["rate<0.01"],
  },
  summaryTrendStats: ["med", "p(95)", "p(99)", "max"],
};

const uploadRetrySuccess = new Rate("upload_retry_success");
const unexpectedErrors = new Rate("unexpected_errors");
const status429 = new Counter("status_429");
const status503 = new Counter("status_503");
const journeyDuration = new Trend("journey_duration", true);

// ~300 KB JPEG-shaped payload (starts with the JPEG signature the server checks).
const proof = new Uint8Array(300 * 1024);
proof.set([0xff, 0xd8, 0xff, 0xe0]);
for (let i = 4; i < proof.length; i++) proof[i] = (i * 31) & 0xff;

function record(response, step, allowed) {
  if (response.status === 429) status429.add(1, { step });
  if (response.status === 503) status503.add(1, { step });
  const expected = allowed.includes(response.status) || response.status === 429 || response.status === 503;
  unexpectedErrors.add(!expected, { step });
  if (!expected) {
    let message = "";
    try { message = String(response.json("message") || "").slice(0, 120); } catch (_) { message = String(response.body || "").slice(0, 120); }
    console.warn(`unexpected ${step} status=${response.status} message=${message}`);
  }
}

/** Session cookies are Secure; send them explicitly because this runs over the private network. */
function cookieHeader(response, previous) {
  const jar = { ...previous };
  for (const [name, values] of Object.entries(response.cookies)) if (values.length) jar[name] = values[0].value;
  return jar;
}
const asHeader = (jar) => Object.entries(jar).map(([name, value]) => `${name}=${value}`).join("; ");

export default function () {
  const started = Date.now();
  const n = exec.scenario.name === "steady" ? 600 + exec.scenario.iterationInTest : exec.scenario.iterationInTest;
  const ip = `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
  const studentId = `R${RUN}-${n}`.slice(0, 30);
  const base = { "X-Forwarded-For": ip, Origin: `https://${SITE}` };
  const noJar = new http.CookieJar();

  const register = http.post(`${BASE}/auth/register`, JSON.stringify({
    fullName: `Rush Student ${n}`, studentId, batch: "60", department: "CSE", section: "A",
    email: `rush-${RUN}-${n}@example.test`, password: `Rush-pass-${RUN}-${n}`,
  }), { headers: { ...base, "Content-Type": "application/json" }, jar: noJar, tags: { step: "register" } });
  record(register, "register", [200, 201]);
  if (!check(register, { "signed up": (r) => r.status === 200 || r.status === 201 })) return;
  let cookies = cookieHeader(register, {});

  const registration = http.post(`${BASE}/registrations`, JSON.stringify({ eventId: EVENT_ID, studentId }), {
    headers: { ...base, "Content-Type": "application/json", Cookie: asHeader(cookies) }, jar: noJar, tags: { step: "registration" },
  });
  record(registration, "registration", [201]);
  if (!check(registration, { "registered": (r) => r.status === 201 })) return;
  cookies = cookieHeader(registration, cookies);
  const registrationId = registration.json("registration.id");

  let uploaded = false;
  for (let attempt = 0; attempt <= 5 && !uploaded; attempt++) {
    if (attempt > 0) sleep(10);
    const upload = http.post(`${BASE}/payments/registrations/${registrationId}/proofs`, {
      externalChannel: "bKash", transactionReference: `TX-${RUN}-${n}`, amount: "500",
      proofFile: http.file(proof.buffer, "proof.jpg", "image/jpeg"),
    }, { headers: { ...base, Cookie: asHeader(cookies) }, jar: noJar, tags: { step: "upload" } });
    record(upload, "upload", [200, 201]);
    uploaded = upload.status === 200 || upload.status === 201;
    if (!uploaded && upload.status !== 503) break;
  }
  uploadRetrySuccess.add(uploaded);
  check(uploaded, { "proof uploaded": (ok) => ok });
  journeyDuration.add(Date.now() - started);
}
