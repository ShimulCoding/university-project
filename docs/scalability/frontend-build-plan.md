# Frontend production artifact prototype

## Decision and scope

An isolated Windows prototype proves that the existing frontend can produce a standalone artifact with the unchanged production dependency gate, real Edge/CSP behavior, static chunks and bundled fonts. It does **not** establish a reviewed Linux frontend image or release acceptance. No tracked frontend source, configuration, package, lockfile or Dockerfile was changed. Main, the owner's frontend output, ports3000/4000, private environment, MFA and existing data were untouched.

Baseline source was inspected at `4629929`. The prototype at `.cache/scalability/frontend-artifact-ec1259bd` contains171 allowlisted tracked frontend/root manifest/configuration files and a regular-file copy of installed dependencies:35,641 files /907,993,368 bytes. Owner environment files and dependency junctions were excluded from that copy. Next build and standalone runtime processes receive allowlisted OS settings plus explicit synthetic/local configuration; the API base is `http://127.0.0.1:4300/api`. No original generated Prisma client constructor is called by these frontend helpers. However, the native-peer orchestration helper imports the root `verify-native-backend.mjs`, whose transitive `verify-local-database.mjs` import statically imports the original Prisma package. The separately discovered Prisma6 import-time dotenv path therefore means **full parent-process environment isolation is not established for this orchestration run**. The previous `ownerEnvRead:false` evidence field was an unsupported claim and is corrected to this explicit caveat. Explicit container configuration/database targeting and standalone browser/artifact results remain valid; they do not prove that the parent process never read owner environment bytes. Future orchestration must use the proven isolated verification workspace/import graph.

The current [official Next output documentation](https://nextjs.org/docs/app/api-reference/config/next-config-js/output), fetched2026-10-16, describes standalone tracing, a monorepo tracing root, separate static/public copies and Windows junction portability limits. Installed Next is16.4.0; the live documentation labels its latest release16.4.1. No dependency upgrade was attempted here.

## Smallest proposed source change

In `frontend/next.config.ts`, add `output: "standalone"` and `outputFileTracingRoot: path.join(__dirname, "..")`, with a `node:path` import. Both additions were made only inside the ignored prototype. Preserve `agentRules: false`, strict React mode, disabled powered-by/raw framework logging, explicit development origins and all security headers. Preserve the proxy's fresh nonce, private/no-store policy, backend-origin CSP and existing application/authentication behavior.

A future frontend build stage should use an approved immutable Node/Linux base, exact lockfile and explicit allowlisted public source context. Install build dependencies only in that stage, generate the production build, then copy the traced standalone tree into a separate final stage. In this npm workspace, the emitted entry is `frontend/server.js` beneath `.next/standalone`, with its own partial `node_modules` at the artifact root. Copy `frontend/public` to that artifact's `frontend/public` and `.next/static` to its `frontend/.next/static`. The API public base is a reviewed build input; the browser bundle must not inherit the owner's development URL or secrets.

Do not copy the complete build dependency tree, source environment files, `.next/cache`, diagnostics, private configurations or backend upload/runtime material into the final image. The final frontend needs its own proven unprivileged/read-only/resource/network contract, cache-write behavior and lifecycle checks; backend-image acceptance does not supply these automatically.

## Actual build and artifact evidence

Both `next build` runs passed TypeScript and compiled identical **41 app-path manifest entries** (including framework entries) from the same copied inputs. The first used the original configuration; the second added only standalone/tracing settings. Observed elapsed times were91,837ms and39,262ms. Execution order, dependency/font/OS cache warmth and different output work prevent interpreting those times as a speed improvement.

| Measured tree | Regular files | Bytes | Meaning |
| --- | ---: | ---: | --- |
| Original `.next` build output |1,089|77,945,771|Build output, including build material; not a reviewed deployable runtime baseline. |
| Standalone before public/static copy |2,050|33,159,637|Next's traced server/dependency tree. |
| Standalone with public/static copy |2,123|36,775,800|Includes66 static files /2,057,023B and seven public files /1,559,140B (four fonts, OFL/readme and an empty tracked placeholder). |
| Standalone with audit provenance |2,128|37,165,099|Same application plus the exact root manifest, emitted trace metadata and one additionally referenced framework program. |

All measured artifact trees contain zero symbolic links/junctions. These rows have different scopes and are not a like-for-like runtime size reduction or VPS capacity measurement.

The existing runtime verifier expects a root package manifest and server trace metadata beyond Next's minimum server output. The prototype copies the **exact44 emitted NFT files** as provenance; existing route/proxy traces are replaced with identical build output and only missing metadata adds files. The original trace set references `node_modules/next/dist/compiled/next-server/server.runtime.prod.js`, which the minimal standalone selection otherwise omits. Copying that exact installed production framework file makes the retained trace claim complete. This is adaptation to our audit contract, not evidence of a Next startup bug.

After that packaging step, all **8,274 trace references** resolve within the artifact, with zero missing/outside paths and zero known development-chain paths. The unchanged `verify-runtime-dependencies.mjs` frontend gate passes:15 installed package entries,716 emitted files /6,329,716 scanned bytes,44 traces. No package/import/path exclusion or assertion was weakened, and no heuristic false positive needed a waiver.

Current official npm audits were run on the copied frontend lock graph with empty explicit user/global npm configurations and a separate ignored cache. Production audit exits0 with zero advisories; full audit exits1 with the same seven high development entries (`braces`, `chokidar`, `micromatch`, `fast-glob`, `tailwindcss`, `eslint-config-next`, `@next/eslint-plugin-next`). This does not certify embedded framework binaries or a future Linux OS image.

## Runtime and browser proof

The standalone server ran on loopback3500 with a module-resolution guard that refuses CommonJS dependency resolution outside its artifact. Static `/_next/static/…` chunks and `/fonts/NotoSansBengali-Regular.ttf` returned200; no outside-artifact resolution was observed. Client, PDF, UI and security-policy13 verifiers passed against the copied source/dependencies.

The first Edge check correctly failed while API4300 was offline: dashboard server rendering called the backend and displayed the existing503 error boundary. That result was retained rather than treated as browser acceptance. The successful rerun used the real reviewed backend image `sha256:0f9b638e9d5349170ab39af1713f9307afd529d200da4cedf5a5300e6ff0d3bb`, supplied explicit values derived from the ACL-checked owned fake pooled fixture. No synthetic API replaced the required backend. This explicit child/container environment does not close the parent import caveat above.

The uniquely labeled temporary backend peer used UID10001:10001, a read-only root, all capabilities dropped, no-new-privileges,0.5CPU,256MiB memory, zero additional swap, PID64,16MiB private `/tmp`, the owned internal database network and no published Docker ports. Its bounded validated relay exposed only local4300. Unauthenticated product `/api/auth/me` returned401; production scanner unavailability still denied a synthetic scan with503. No password submission, account/MFA fixture, upload persistence or mail send occurred. The peer stopped with exit0 and local4300 was confirmed released; no existing service was stopped.

The existing **15 real Edge/HTTP checks pass** against that peer and standalone frontend: attacker nonce/policy replacement, nonce-bearing scripts, distinct response nonces, strict production CSP, frame denial, disabled identifying header, no-store/referrer/nosniff policy, actual password-visibility hydration and blocked injected scripts/framing. The PDF verifier exercises actual PDFKit import/generation, Bengali/Latin fonts and PDF parsing in Node. An actual browser PDF download from this standalone artifact, authenticated finance/student/MFA/reset flows and full public design coverage were **not** executed in this prototype and remain open.

Aggregate evidence is retained privately in the prototype's `build-results.json`, `artifact-report.json`, `adapted-gate-report.json`, `trace-audit.json`, `advisory-summary.json`, `runtime-report.json` (initial failure), `native-peer-browser-report.json`, `native-peer-evidence.json` and `notice-inventory.json`. Helper scripts remain ignored. Never publish runtime environment profiles or raw diagnostic logs.

## Remaining release gates

| Gate | Required next work |
| --- | --- |
| Native Linux frontend image | Build on the target platform with immutable approved base/OS packages and exact npm lock. This Windows artifact includes Windows/WASM Sharp variants; it must not be relabeled as a Linux image. Inspect final contents, layers, UID, capabilities, resource limits, network, runtime writable paths and graceful shutdown. |
| Dependency and image proof | Repeat the unchanged runtime gate on the actual final image; retain complete trace/source provenance and current production/full audits. Scan actual OS, native and embedded components; review every finding and ensure build dependencies/secrets are absent from every final layer. |
| Notices and redistribution | Default tracing retains **zero dedicated LICENSE/COPYING/NOTICE files across15 installed package roots**. Thirteen copied source package roots have dedicated notices available for explicit retention; `@next/env` and `client-only` lack such files in their installed roots. Establish their authoritative license linkage and retain applicable notices for nested/embedded packages and browser bundles (including PDFKit/fonts). Sharp package declarations include Apache2/LGPL3/MIT combinations; declaration/presence checks do not complete source-offer or other redistribution obligations. No legal/license approval is claimed. |
| Actual application integrations | Repeat applicable real public-design/PDF-download, student/financial/workspace, session/MFA/reset browser checks with the final frontend and reviewed backend. Preserve same-origin/cookie/CSP behavior, protected API authorization and disabled real integrations. No existing factor or owner dataset is a fixture. |
| Host and capacity | Whole-stack2CPU/4GB resource enforcement, latency/RPS, memory/CPU/asset budgets, failure/recovery and sustained load remain unmeasured. Windows build times and static file counts are not production capacity. |

If any packaging or runtime gate fails, retain the ignored evidence and stop that prototype. Reverting the proposed snapshot-only configuration or removing the standalone choice in a separate diagnostic copy does not require changing any real application configuration or database. No tracked frontend implementation should be committed until the independently reviewed Linux build/packaging changes and their acceptance scope are concrete.
