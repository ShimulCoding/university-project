# Native backend image: build boundary and acceptance plan

## Node security carrier continuation: 2026-10-27

The recipe now uses the official [Node24.22.1 security release](https://nodejs.org/en/blog/release/v24.22.1), published on the [October security release page](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases). This closes the earlier unavailable-carrier input gate only. The release addresses High TLS/DNS/Brotli issues and updates bundled OpenSSL to3.5.9; it is not blanket clearance of application or Debian advisories. Direct official release-index metadata observed on2026-10-27 reports `security:true` and date2026-10-20, while the human release page dates the release2026-10-21; both observations are retained without treating their dates as identical.

Official registry bytes were SHA256-checked against `Docker-Content-Digest`: index `sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205`, Linux amd64 manifest `sha256:2dd9a4f758e173b65fee15388f7706af6fb01ef50cf7a2c0538711d67a6981ae`. The exact carrier was pulled, then inspected with network disabled, UID/GID10001, read-only root, dropped capabilities and finite resource/deadline bounds. Actual Node is24.22.1, npm11.19.1, bundled OpenSSL3.5.9, binary SHA256 `e32e2d16081cf644f88392934288086e7662529d0d43277c34f7aad2207cfafb`. Genuine157,609-byte Node LICENSE remains SHA256 `5888dbb9a1d2b18f2c3e6c5f6af1b39de658372b402a0577b002777f14c62ace`. Recipe checks require both exact binary and notice hashes. No registry-token value is retained or printed; image signatures/attestations remain unverified. Evidence: `.cache/scalability/backend-node-20261027/official-registry.json` and `carrier-inspection.json`.

All136 prior source contracts remain and seven patched-carrier/version/hash/npm negatives raise the total to143. Native fixture environment's nine controls remain, with seven explicit immutable-image argument checks raising its pure total to16. No historical image default is restored.

Fresh denied-by-default public context `.cache/scalability/backend-native-20261027-xgCATS/` contains188 files/974,933bytes; manifest SHA256 `eaa0604d4a11374090574bdae0aa0b5d190b0520fa9b020af51cc117a5768ed1`. The runtime-target build **fails closed**, exit1 after31,661ms. Its120-package production install completed, but the required official production audit exits1 with **five package entries: three High and two Moderate**. A separate nonroot isolated install repeats all tool-absence checks successfully and reproduces the audit failure; raw report `production-diagnostic.json`. No final runtime image was exported; no runtime image/native/application acceptance is claimed. The required audit remains fatal with its complete findings visible.

Current blocking advisories are [body-parser](https://github.com/advisories/GHSA-27r3-jxmh-p828) `<2.4.0`, [multer](https://github.com/advisories/GHSA-q7qp-rjg7-q26m) `<2.5.0`, [Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) `<4.6.6`, [ip-address](https://github.com/advisories/GHSA-rxp7-6hxx-x8q5) `<=10.7.3`, and Nodemailer `<10.1.4` ([nested comments](https://github.com/advisories/GHSA-8c8m-p3m8-cjg8), [group delimiters](https://github.com/advisories/GHSA-m943-m63m-w62w), [quoted local parts](https://github.com/advisories/GHSA-85x2-q946-cp5h)). Dependency updates and compatible application regressions are a separate coordinated concern; this image task changes no lockfile or application behavior.

Separately, clean-environment official audits of the copied whole-workspace lockfile both exit1: production/full each report six package entries (one Critical/three High/two Moderate), adding Next16.4.0 ([image optimization](https://github.com/advisories/GHSA-2464-fhr4-w9xw), [cached typed arrays](https://github.com/advisories/GHSA-673q-mjm6-r5xr), [Server Actions denial of service](https://github.com/advisories/GHSA-p3m5-59mp-jv5r)). This current feed no longer returns the historical seven-development-entry result; historical reports remain unchanged. Raw reports are `fresh-npm-audit-production.json`, `fresh-npm-audit-full.json` and `fresh-npm-audit-execution.json`. The first sandboxed audit spawn failedEPERM and remains recorded separately; an early non-overwriting rerun refused existing empty npmrc files before execution. The successful scoped repeat uses fresh report/npmrc names. These failures did not bypass a gate or read owner settings.

A separate **builder-only** target completes explicit native Prisma generation, TypeScript compilation and engine `ldd`, exit0 after50,381ms; report `build-builder.result.json`. Its image `sha256:0b08669e06ac4a92d92b0c464f395e778732834a95f747d7d78a80ddeaf9a4fe` contains development build tools and must never be used as a runtime substitute. No application was started or database contacted. Builder success does not waive the runtime-target audit failure.

The current official Trivy database registry manifest resolved to `sha256:b81c0e0f5b23d6ed43d02946377cfa2700b9c8b4aecc2191141e05b56029efb2` (compressed layer136,202,035bytes). Resolving metadata is not downloading/scanning the database. No new-artifact OS/all-layer scan can certify a runtime artifact that was not produced. Earlier scanner failures and residuals remain below. Owner environment/data/MFA, existing runtime containers and main remain untouched. Before build:Cfree5,384,888,320B/Efree61,993,320,448B; after failed build:Cfree5,385,187,328B/Efree60,984,979,456B. All context/evidence is on ignoredE storage; no cleanup, daemon restart or host-setting change occurred.

## Historical current-source packaging continuation: 2026-10-19

The earlier `0f9b638e...` artifact and its483 inspection/28 startup checks below predate the shared-quota code and dependencies. They are historical evidence. The new packaging concern preserves all117 prior pure controls and adds19: **136 pure contracts pass**, including CRLF, exact Redis version/license, notice byte tampering/absence, final retention and narrow third-party context exceptions. `verify-native-backend.mjs --self-test` passes9; startup now requires an explicit immutable image ID and records the observed Node version. Its historical production-fixture derivation still needs separately coordinated fake shared-quota plumbing before current-image startup. No startup is claimed here.

The official [Node release index](https://nodejs.org/dist/index.json) and [24.22.0 release](https://nodejs.org/en/blog/release/v24.22.0), checked2026-10-19, list24.22.0 (Oct14, npm11.19.1) as the latest24 release. The [High security release announcement](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases) still schedules the24.x fix on/afterOct21; it is not published in that index. The official registry's24.22.0 Bookworm tag resolves to index `sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5`, amd64 manifest `sha256:ec857ea6bb60cb3d0fa4d97495590c5fe7d51be8572c307b55957eeb06569cf7`. Its exact-carrier pull stalled; after approximately15minutes only that task's argv-checked download CLI was cancelled (exit1). Actual24.22 carrier bytes/notice were not obtained, so the recipe retains the previously checked24.21.0 pin. **Node update/security acceptance remains open.** No mutable replacement, checksum bypass, daemon restart or source fallback was used.

The official `@redis/client6.3.0` tarball declares MIT but omits the notice. The context now admits only `third_party/README.md` and `third_party/licenses/redis-client-6.3.0-LICENSE` in addition to its prior exact public inputs. The production stage copies the genuine1074-byte notice into the installed package, checks SHA256 `a57b250a5bf03d7afe55b74063313f2adb7b00d546c0ab149a89398333fe3cc8` before payload hashing, retains upstream provenance, and checks the notice again in the final image. The runtime payload gate independently checks those bytes/version/license. No installed host dependency was edited.

Evidence directory: `.cache/scalability/backend-native-20261019-7zD0ly/`. The188-file973,753-byte copied context excludes owner environments, dependencies, uploads and links. Original/copy bytes and hashes are rechecked after the build; manifest SHA256 `5842ffead9771d8bd20c31953e83b6cb6103cb5b4a53b943695da23273104e08`; source lock SHA256 `7ac1a03402f1dcb98ccae372954e8110b8a64aa8898ace699a97b548b449d675`.

Executed inside that context, using existing Docker29.9.0, Buildx0.38.0, BuildKit0.34.0/default docker driver and the reviewed cached immutable carriers:

```sh
timeout --signal=TERM --kill-after=30s 1200s docker buildx build --builder default --platform linux/amd64 --file infra/scalability/Backend.Dockerfile --target runtime --tag mu-scale-local-backend:quota-20261019-7zd0ly --progress=plain --load .
```

| Current exact artifact / gate | Actual result |
| --- | --- |
| Build | Exit0;161,090ms, cached carriers; no peak-resource or performance comparison claimed |
| Immutable image | `sha256:92ad9ee00f06d8fc07545be3fa1306e338a507800aa786d4d8160727449bc697`;487,885,842 image bytes |
| Exact-image native/filesystem inspection | 511 checks;4,267 payload files/120,256,259 counted node_modules/dist bytes; all4,265 recorded payload hashes match; current compiled quota wiring and Redis notice/provenance present |
| Native inputs | Node24.21.0/npm11.19.0; Prisma6.19.3; unchanged checked Node/native-engine hashes from the historical table; actual linkage and native module load pass |
| In-image production audit / known-chain boundary | Audit0;120 installed manifest entries; build/CLI/dev chain absent |
| Fresh copied-public-lock registry audits | Production exit0/total0; full exit1/seven High development entries. Raw JSON retained; no audit failure masked |
| Actual npm notice inventory | 119 package roots/119 retained notice entries, including Redis's copied genuine MIT notice and cookie-signature's full MIT README. This is notice presence, not complete legal acceptance |
| Inspection restrictions | Network none, UID/GID10001, read-only root, CapEff0/NoNewPrivs1; kernel CPU`50000 100000`, memory268,435,456B, swap0, PID64 |
| Host headroom | Before:Cfree4,111,974,400B/Efree63,041,908,736B; after:Cfree4,179,820,544B/Efree62,183,862,272B. Context/log/cache/output on ignoredE storage; no host setting/data cleanup |

No application, DB, quota store or mail connection was started. Current-image startup/shared-mode/API/browser/real-scanner/capacity gates remain open, as do new-artifact OS/advisory/all-layer scans and complete license obligations. Historical scanner exit23 remains an unresolved result below; it is not a fresh scan of this artifact. Keep existing services on their previously selected identities until separately coordinated integration passes. Rollback of this packaging draft restores only its recipe/gates; preserve the owned image/evidence and all data.

## Scope and current evidence

This concern adds `infra/scalability/Backend.Dockerfile`, its Dockerfile-specific context allow-list and `scripts/scalability/verify-backend-build-contracts.mjs`, then builds and inspects only an owned native image. No package manifest, application behavior, Compose service, database, owner environment, account or MFA factor changes. The definition never runs migrations or seeds. It is a local/staging build input; no production environment exists.

Hypothesis: a fresh native build with explicit locked installs and a separate runtime payload excludes the vulnerable build chain, Windows engines, application source and privileged operator tools from the final backend. Before: no reviewed native backend image/context contract. Historical baseline:117 pure contracts and the patched pre-quota image's483 filesystem/native-library/kernel checks pass. The current-source continuation above supersedes those artifact counts. These are correctness/security boundary measurements, not request latency or capacity evidence. Advisory findings are recorded in [image-security-review.md](image-security-review.md). An early negative exposed that flags alone did not require the `ci` verb; the gate now requires the verb and fingerprints every reviewed shell body, so an extra command cannot retain old markers and evade review.

The parent inspected the pinned Node image with network disabled: Node `v24.21.0`, npm `11.19.0`, genuine notice `/usr/local/LICENSE` with SHA256 `5888dbb9a1d2b18f2c3e6c5f6af1b39de658372b402a0577b002777f14c62ace`. Its CA/OpenSSL absence was recorded. A full C: drive/WSL I/O interruption initially stopped native work; [approved host recovery](host-storage-recovery-review.md) later restored it without pruning/repair/data loss. Native linkage and patched-backend bounded startup/drain28 checks now pass, with740ms shutdown on only owned fake restricted-DB fixtures. Explicit all-layer regular-file traversal is complete with classified18 backend/10 pooler raw secret patterns and a successful removed-key control. **Full license acceptance, real-scanner integration and capacity remain open. OS advisory scans ran and remain failing; they are not an unexecuted or waived gate.** See the linked image review for exact identities, detector limits and public vendor fixture associations.

## Stage graph and fixed inputs

```mermaid
flowchart LR
  CA[Passive pinned official CA carrier] --> Base[Debian runtime base: verified trust and TLS]
  Node[Passive pinned Node 24.22.1 toolchain] --> Base
  Node --> BuildBase[Build base: npm 11.19.1 only here]
  Base --> BuildBase
  Context[Allow-listed manifests/source/schema/gates] --> BuildBase
  BuildBase --> Builder[Locked dev install: explicit native Prisma generate and TSC]
  BuildBase --> Prod[Separate locked production install: omit dev and optional]
  Builder -->|dist / generated client / engine notice| Prod
  Prod -->|checked dependency payload / dist / manifests / provenance / notice| Final[Nonroot runtime: Node binary plus runtime packages]
  Base --> Final
```

| Input | Exact pin / role | Evidence and remaining gate |
| --- | --- | --- |
| Node carrier | `node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205` | Actual carrier version/binary/notice pass2026-10-27; fresh final runtime blocked by application dependency audit. Only Node binary/notice enter runtime; only npm directory enters build stages. Image signature is unverified. |
| Runtime OS | `debian:bookworm-slim@sha256:7c7b2c966bc9ee8cedfeef67e0e279108992c77681fa595db4a9d65c06ccc587` | Same approved OS input as PgBouncer. Runtime inherits no Node carrier layers. OS package manifest retained; complete advisory review remains open. |
| Trust carrier | `buildpack-deps:bookworm-curl@sha256:a74523d7cca2436f4e3b6f5e47049d1830efbf473c33ebdf5a666f6f77425ebf` | Reuses the parent-reviewed public bundle/notice from [PgBouncer's bootstrap](pgbouncer-build-plan.md). Both hashes are checked before package network traffic; no carrier commands execute. |
| Native Prisma | Client/CLI/engine package `6.19.3` from existing SHA512 npm lock entries | Explicit native generation, generated-client/native-library load and final linkage pass. No datasource credential/connect/migration. Engine SHA256 recorded below; vendor checksum handling remains enabled. |
| TypeScript | `5.9.3` from existing lock | Existing backend TSC project; no compile setting is weakened. Compiler is confined to builder. |
| npm | `11.19.1` from passive Node carrier | Actual version/locked install and tool absence pass2026-10-27; production audit now fails5 package entries. Lifecycle scripts remain disabled and no host credential/cache input is passed. |

Prisma6's [generation instructions](https://www.prisma.io/docs/orm/v6/prisma-client/setup-and-configuration/generating-prisma-client) and [OS deployment guidance](https://www.prisma.io/docs/orm/v6/prisma-client/deployment/deploy-to-a-different-os) support explicit generation for the target OS. Its [system requirements](https://www.prisma.io/docs/orm/v6/reference/system-requirements) identify native OpenSSL/runtime requirements. Documentation and native library loading do not establish application/DB/pooled compatibility or capacity.

### OS packages and trust

Signed HTTPS Debian Bookworm/security sources replace inherited repository definitions. Certificate and hostname verification, signed archive keyring, Release expiry and fail-closed APT update remain enabled. Bootstrap public bundle SHA256 is `714d457d580922dbf1d0be8bd35ba236a842b50b0072ae791582a19adef772a5`; imported genuine notice SHA256 is `e85e1bcad3a915dc7e6f41412bc5bdeba275cadd817896ea0451f2140a93967c`. No insecure HTTP/TLS/bootstrap workaround exists.

| Direct package | Version | Purpose / official metadata |
| --- | --- | --- |
| ca-certificates | `20250419~deb12u1` | Verified HTTPS trust; [Debian](https://packages.debian.org/bookworm/ca-certificates) |
| libstdc++6 | `12.2.0-14+deb12u1` | C++ runtime for Node/V8; explicit pin even when inherited; [Debian](https://packages.debian.org/bookworm/libstdc%2B%2B6) |
| libssl3 | `3.0.22-1~deb12u1` | Native Prisma OpenSSL3 library; [Debian](https://packages.debian.org/bookworm/libssl3) |
| openssl | `3.0.22-1~deb12u1` | Prisma platform discovery and CA package tooling; [Debian](https://packages.debian.org/bookworm/openssl) |
| perl-base | `5.36.0-7+deb12u4` | Debian security update fixes thirteen reported CVEs inherited from the pinned base, including seven High/Critical. Signed package metadata, archive SHA256 and the actual installed version/notice are checked; [Debian fixed-version record](https://security-tracker.debian.org/tracker/CVE-2026-13221). |

The reviewed architecture is only amd64; upstream [Node's current Bookworm slim definition](https://raw.githubusercontent.com/nodejs/docker-node/main/24/bookworm-slim/Dockerfile) comments that libatomic1 is for ARM. This definition does not add an unproved ARM dependency or claim multi-architecture compatibility. Actual `ldd` must pass for both Node and the generated native engine. An omitted dependency is a build failure requiring investigation, never a skipped linkage test.

Direct versions are fixed; transitive APT resolution still uses live signed repositories. The complete package/version/architecture manifest is retained. This is not a complete transitive OS lock or bit-for-bit rebuild promise. Missing/conflicting pins fail; a reviewed input update is required, with no forced downgrade or unsigned source.

## Context, dependencies and final payload

[Docker's context rules](https://docs.docker.com/build/concepts/context/) define the Dockerfile-specific ignore filename and ordered exceptions. The context starts excluded and admits only root lock/manifest/TSC base, backend manifest/TSC/schema/TypeScript source, frontend manifest for npm workspace resolution, and the two dependency/artifact gates. Node modules, builds, fixtures, migrations, seeds, uploads, `.env`, Git, cache, hidden paths and unrelated source are excluded. No remote ADD, build argument, secret mount or whole-repository COPY is supported. The pure path model deliberately supports this reviewed subset; it does not replace Docker's actual context interpretation. The executed build used an independently copied owner-only clean context:180 allowed source/parser files, zero symlinks/private inputs, source/copy hashes compared before/after. No owner cache or environment was passed to Docker.

The builder installs locked backend dependencies, explicitly generates Prisma and compiles existing backend source. No Windows node_modules or old `dist` enter it. A separate stage installs `--omit=dev --omit=optional --ignore-scripts --bin-links=false` for the backend workspace. The lock marks Prisma CLI and TypeScript `devOptional`; actual install and final absence gates now pass. The [npm-ci documentation](https://docs.npmjs.com/cli/v11/commands/npm-ci/) explains frozen-lock validation, workspace filtering, omission and lifecycle-script control. Optional omission may still expose an undeclared application dependency; full runtime tests remain required. Do not delete packages blindly or relax an absence assertion.

The final runtime takes production node_modules, generated native client, compiled backend/dist, root/backend manifests, provenance and the engine notice. It does not inherit npm/build-source layers. The generated client's own schema metadata is part of that client; the original schema/migrations and operator scripts are excluded. Upstream npm package source/declarations/notices remain genuine package contents, not application source fixtures. Immutable files remain root-owned. UID/GID `10001:10001` has only an empty private upload directory; mode0750 is explicit. Secrets/configuration/real evidence are injected only at runtime by separately reviewed private local Compose plumbing.

The final build checks compiled server presence, native engine linkage, Prisma client version, forbidden paths and payload hashes. Its entrypoint is exec-form Node with SIGTERM; existing application drain remains intact. Environment validation still requires runtime keys/database settings and enforced production scanner configuration. The image does not auto-enroll an admin, weaken MFA/permissions or create an account.

### Audit, provenance and genuine notices

Production npm audit must exit0 and its JSON remains in provenance. It is an independent command following the install, so `--audit=false` suppresses duplicate install-time requests only. **Full source audit still has the known unpatched seven high development entries (SEC-05); keep that failure visible outside this runtime-specific build.** The existing runtime dependency gate checks the known chain against installed manifests and emitted backend JS. The new gate checks declared native payload paths/required files, prohibited tool packages/Windows engines/private paths and the sole controlled workspace symlink. Neither is a general binary CVE scanner, SBOM or proof of complete security.

Retain installed npm packages' real LICENSE/COPYING/NOTICE files, the separate genuine `@prisma/engines/LICENSE`, Node's checked notice and Debian copyright/common-license files. Actual patched-image inspection finds117 npm package roots with retained notices:116 dedicated files plus cookie-signature1.0.6's complete MIT notice in its1490-byte README, SHA256 `1621ed10d0b2f865eb8608e0474a356cf7a9737a384b6593b61b30a9f6e50366`. The image label uses `NOASSERTION` for the whole private project artifact; it invents no project license or blanket MIT assertion. Complete resolved OS/embedded license obligations, source-offer and third-party engine notice review remain open. Provenance includes Node/npm versions, OS and installed-production package manifests, source-lock SHA256, payload hashes, audit and known-chain/native payload reports. Hashes bind the copied files; they do not prove build reproducibility or a signed supply chain.

## Executed and planned gates

Executed locally on native Windows, using only public source/manifest and synthetic path descriptors:

```powershell
node --check scripts/scalability/verify-backend-build-contracts.mjs
node scripts/scalability/verify-backend-build-contracts.mjs
```

Result:117 pure checks after the Perl security pin, zero database connections/application processes/private environment reads. CRLF input passes. Negatives cover mutable bases, executable carriers, secret/context channels, Windows client, script/CI/optional-tool isolation, native generation/linkage, masked audits, trust/pins/notices, extra shell commands, root runtime, shutdown, parser coverage, registry/integrity/local-link drift and missing/unsafe runtime payload entries. The Linux `/app` modes only read public in-image manifests/payload and never import the app/connect to DB.

Executed after approved host recovery, from the fresh copied context on the existing default/docker builder:

```sh
timeout --signal=TERM --kill-after=30s 1200s docker buildx build --builder default --platform linux/amd64 --file infra/scalability/Backend.Dockerfile --target runtime --tag mu-scale-local-backend:node24.21.0 --progress=plain --load .
```

The wrapper retains private full log and exit/timing JSON under `.cache/scalability/backend-native-20261012-dbce3a7e/`. Native Windows context preparation used Node24.13.1; local WSL Docker29.9.0, Buildx0.38.0, BuildKit0.34.0, existing default/docker driver. No driver/plugin was installed. Build exit0; one observed duration43,606ms with cached approved base images, not a reproducibility/performance comparison. Peak build CPU/RAM was not profiled; no whole-VPS budget is claimed.

| Measured artifact / evidence | Actual result |
| --- | --- |
| Fresh copied source/parser context | 180 files /926,472 bytes; manifest SHA256 `5184caa9a1767cb211b366371e83f45c1d2f47c8e72defb3ade5f3a7a4356ad6` |
| Context secret scan | Gitleaks exit0/0 leaks; scanner reported585,367 scanned bytes (not a claim that every copied byte was scanned) |
| Owned verifier SAST | Semgrep68 applicable JavaScript rules /one file /0 findings /~100%parsed |
| Existing builder's Dockerfile check | `docker buildx build --builder default --check --platform linux/amd64 --file <same-context>/infra/scalability/Backend.Dockerfile --target runtime <same-context>`; exit0/no warnings, no RUN executed |
| Image identity | `sha256:288b50af94e97e3e8f692176e1a6988a5029e46794e95b2bbc10717cf83063f6` |
| Docker image `.Size` | 462,766,361 bytes; not compressed transfer size or incremental disk growth |
| Final in-image app payload | 2,295 files /114,834,632 counted bytes; this counter includes root/backend manifests in the file count but counts bytes for the walked node_modules/dist subset only |
| Payload checksum validation | All2,293 recorded node_modules/dist file hashes match in the actual final image |
| Native Node binary | v24.21.0; SHA256 `7fde7b8afa198da66257f42ee2001d874c7355631e6d1579a5fb5ef1f246df4c` |
| Native Prisma engine | Client6.19.3, commit `c2990dca591cba766e3b7ef5d9e8a84796e47ab7`; native module loads; SHA256 `a2924eab1c78a0a7bb67edac5738939fa10589ef073af5542f53812a22e4a7d8` |
| Production dependency audit | Explicit npm audit exit0/total0; known-chain gate118 installed package entries/affected chain absent |
| Actual final filesystem / version / linkage / notice inspection | First network-disabled inspection473 assertions, including per-directory type checks; native engine loads, both ldd checks have no missing library, app root is only manifests/node_modules/dist, forbidden owner/source/CLI paths absent; no app started/DB connected |

A second inspection passes480 assertions and verifies effective restrictions through cgroup/proc files rather than Docker arguments: CPU quota `50000 100000`, memory268,435,456 bytes, extra swap0, PID64, actual UID/GID10001, CapEff0, NoNewPrivs1 and read-only root mount. Both containers used `--network none`, exact immutable image ID, no environment/configuration/DB credentials, a read-only bind of the public verifier, finite outer timeout, all capabilities dropped and no-new-privileges. These bounds describe inspection containers only; they do not prove the complete application fits those limits. No retained application/evidence volume was mounted.

The patched build observed 46,522ms and produced image `sha256:0f9b638e9d5349170ab39af1713f9307afd529d200da4cedf5a5300e6ff0d3bb` (474,757,814 image bytes). Its network-disabled inspection passes483 checks, including the same2,293 application payload hashes and native Node/Prisma engine hashes, actual Perl u4 and genuine notice byte identity. The larger image retains the inherited lower layer plus the vendor security update; the size increase is disclosed, not presented as a performance improvement.

Inspecting genuine notices and selected runtime dependencies is not complete legal/SBOM/CVE acceptance. Both pinned comparison and refreshed advisory editions were scanned, with all findings retained and nonzero scanner exit23. Complete image-layer hash linkage passes15 layers. An independent bounded reader subsequently streams all6,401 regular files/332,995,789 bytes across these layers, including superseded files, to Gitleaks8.30.1:18 raw findings, classified in image-security-review.md. The valid synthetic lower-layer RSA key remains detectable despite a later whiteout; Gitleaks's opaque-archive mode missed this control and is not used as coverage proof. Public GnuTLS self-test keys, npm examples/tests and a public debug vendor CI token account for the reviewed findings; no token was tested against its service. Detection still has rule/encoding/nested-archive/non-regular-metadata limits. No signed-artifact, full browser, real-scanner or capacity acceptance is claimed.

The parent's patched-backend integration uses image `0f9b638…` through the previously tested pooler `b5b268…`, not the unactivated patched pooler. Its28 checks include fail-closed production configuration/scanner outage and restricted fake database startup/drain, shutdown740ms. Safe evidence is `.cache/scalability/mu_scale_5c1271ed818c4d50994ff3ea8f193d0e/native-api-37a95dc01510413c9bde41d88550799f/startup-evidence.json`. Follow-up artifacts must repeat these checks against their exact identity.

Remaining acceptance, in order:

1. Host recovery, copied context, native build, actual final Node/engine linkage and payload inspection are passed as bounded above. A future rebuild must rerun them against its exact inputs/image identity.
2. Follow the unsuppressed advisory/residual table in image-security-review.md. Exact OCI manifest/config/all-layer hash linkage, bounded all-layer regular-file secret scan and raw image/license scans have run; license obligations, detector limits and unresolved vendor findings remain open. Preserve the full source audit's unpatched development finding. Review Node24.22.0 (released2026-10-14) and the announced2026-10-21 High security update in a separate immutable input upgrade; current24.21.0 is not described as current or Node-advisory clear.
3. Bounded fail-closed production startup, restricted fake database and drain gates pass28 checks on the patched backend. Verify each future artifact's intended runtime secrets/mount/resource plumbing. Inspection-container limits do not enforce or certify the complete application's future Compose budget.
4. Continue only owned fake local services with a private restricted runtime role. Full finance/upload/document/PDF/API/browser regressions and actual scanner integration remain required against the selected final artifacts. Keep separate migrator cleanup credentials outside runtime. No owner database/MFA target. A runtime payload reduction must remove unnecessary vendor CI/test material before its first final-layer COPY, retain notices/required source, and repeat payload/native/application/secret gates; later whiteouts do not remove shipped lower-layer bytes.
5. Test the same native backend through approved PgBouncer and direct connections, preserve all transaction/race/rollback assertions, then measure the complete VPS model. No image build duration implies request capacity or 50,000-user support.

Rollback: omit this unaccepted image definition from Compose while native gates remain open. After a future accepted immutable image, roll back only the owned service image/configuration to its preceding tested identity; no migration/data rollback or runtime permission expansion is part of this concern. Preserve all fixture/evidence volumes until separately approved cleanup.
