import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, readlink, readdir, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const nodeImage = "node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205";
const nodeBinary = "e32e2d16081cf644f88392934288086e7662529d0d43277c34f7aad2207cfafb";
const trustImage = "buildpack-deps:bookworm-curl@sha256:a74523d7cca2436f4e3b6f5e47049d1830efbf473c33ebdf5a666f6f77425ebf";
const debianImage = "debian:bookworm-slim@sha256:7c7b2c966bc9ee8cedfeef67e0e279108992c77681fa595db4a9d65c06ccc587";
const nodeNotice = "5888dbb9a1d2b18f2c3e6c5f6af1b39de658372b402a0577b002777f14c62ace";
const redisNotice = "a57b250a5bf03d7afe55b74063313f2adb7b00d546c0ab149a89398333fe3cc8";
export function verifyRedisNotice(bytes) {
  assert(Buffer.isBuffer(bytes) && bytes.length === 1074, "Genuine Redis notice length required");
  assert.equal(createHash("sha256").update(bytes).digest("hex"), redisNotice, "Genuine Redis notice bytes required");
  return true;
}
// Seal reviewed shell bodies as well as their named security invariants. A new
// command needs a reviewed recipe/fingerprint change, even if old markers stay.
const reviewedRunHashes = [
  "0a5b4af5b0bb089e85045a86e7041412eb2f8cf7670b7b0560c678bd9910c64b",
  "9e9e2fe20fd63c4afab1aa0e02d6a5103a0f0015a95f60b3515cee253f1e8195",
  "32f73d5c46c3c893fddd2fbd83a13079ccff772e924a67644c1fff20d8a405ed",
  "774f8c76ca9e88b52b7b4f59f0f678c9c2fa6b0f528873837cd215eed0371189",
  "d6d942d2306e2f9076b35225a46d952610e2d6e7505b210a4daefa3eb664adb1",
  "81c5e99ebfcaa84c480594fba64ebd1b29b4c386b1e304433a21b7d5c1f4857d",
  "4e8c6608dfc7610c197ffc0b7c63e499bd2f5ed37dd031163845a456ba1a037b",
  "4e8370ee1f613f1702f3b065e8bde330aeed3bdc9ce00230295e7eb0815c1282",
];
const contextRules = [
  "**", "!package.json", "!package-lock.json", "!tsconfig.base.json", "!backend/",
  "!backend/package.json", "!backend/tsconfig.json", "!backend/prisma/", "!backend/prisma/schema.prisma",
  "!backend/src/", "!backend/src/**/*.ts", "!frontend/", "!frontend/package.json", "!scripts/",
  "!scripts/scalability/", "!scripts/scalability/verify-backend-build-contracts.mjs",
  "!scripts/scalability/verify-runtime-dependencies.mjs",
  "!third_party/", "!third_party/README.md", "!third_party/licenses/", "!third_party/licenses/redis-client-6.3.0-LICENSE",
  "**/node_modules/**", "**/uploads/**", "**/.*",
];
const contextFiles = new Set(contextRules.filter(rule => rule.startsWith("!") && !rule.endsWith("/") && !rule.includes("*")).map(rule => rule.slice(1)));
const blockedPackages = /(?:^|\/)node_modules\/(?:prisma|typescript|tsx|esbuild|braces|micromatch|fast-glob|tailwindcss(?:-animate)?|eslint(?:-config-next)?|next|@next\/eslint-plugin-next|@prisma\/(?:config|engines|fetch-engine|get-platform|debug))(?:\/|$)/;
const hostCopies = [
  "package.json package-lock.json ./", "backend/package.json ./backend/package.json",
  "frontend/package.json ./frontend/package.json",
  "scripts/scalability/verify-backend-build-contracts.mjs scripts/scalability/verify-runtime-dependencies.mjs ./build-tools/",
  "tsconfig.base.json ./tsconfig.base.json", "backend/tsconfig.json ./backend/tsconfig.json",
  "backend/prisma/schema.prisma ./backend/prisma/schema.prisma", "backend/src ./backend/src",
  "third_party/licenses/redis-client-6.3.0-LICENSE /app/node_modules/@redis/client/LICENSE",
  "third_party/README.md /out/provenance/third-party-notices.md",
];
const stageCopies = [
  "--from=ca-trust /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt",
  "--from=ca-trust /usr/share/doc/ca-certificates/copyright /usr/local/share/university-project/licenses/bootstrap-ca-copyright",
  "--from=node-toolchain /usr/local/bin/node /usr/local/bin/node",
  "--from=node-toolchain /usr/local/LICENSE /usr/local/share/university-project/licenses/node-LICENSE",
  "--from=node-toolchain /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm",
  "--from=builder /app/node_modules/.prisma/client /app/node_modules/.prisma/client",
  "--from=builder /app/backend/dist /app/backend/dist",
  "--from=builder /app/node_modules/@prisma/engines/LICENSE /out/licenses/prisma-engine-LICENSE",
  "--from=production-dependencies /app/node_modules /app/node_modules",
  "--from=production-dependencies /app/backend/dist /app/backend/dist",
  "--from=production-dependencies /app/backend/package.json /app/backend/package.json",
  "--from=production-dependencies /app/package.json /app/package.json",
  "--from=production-dependencies /out/provenance /usr/local/share/university-project/provenance",
  "--from=production-dependencies /out/licenses /usr/local/share/university-project/licenses",
];

// Narrow reviewed syntax only; this is not a Dockerfile or dockerignore engine.
export function instructions(source) {
  assert.equal(typeof source, "string");
  assert(source.length <= 65536 && !source.includes("\0"));
  const result = []; let pending = "";
  for (const original of source.replace(/\r\n/g, "\n").split("\n")) {
    const line = original.trim();
    if (!line || line.startsWith("#")) {
      assert(!/^#\s*(?:syntax|escape)\s*=/i.test(line), "Unsupported parser directive");
      continue;
    }
    const continuation = line.endsWith("\\");
    pending += `${pending ? " " : ""}${continuation ? line.slice(0, -1).trimEnd() : line}`;
    if (continuation) continue;
    const match = /^([A-Z]+)\s+([\s\S]+)$/.exec(pending);
    assert(match && ["FROM", "SHELL", "USER", "WORKDIR", "RUN", "COPY", "ENV", "LABEL", "STOPSIGNAL", "ENTRYPOINT", "CMD"].includes(match[1]), "Unsupported Dockerfile instruction");
    assert(!match[2].includes("<<"), "Unsupported heredoc");
    result.push({ kind: match[1], value: match[2] }); pending = "";
  }
  assert.equal(pending, "", "Unterminated instruction");
  return result;
}

export function contextAllows(candidate) {
  assert.equal(typeof candidate, "string");
  assert(candidate && !candidate.startsWith("/") && !candidate.includes("\\") && !candidate.includes("\0"));
  assert(candidate.split("/").every(part => part && part !== "." && part !== ".."));
  if (candidate.split("/").some(part => part.startsWith(".") || part === "node_modules" || part === "uploads")) return false;
  return contextFiles.has(candidate) || /^backend\/src\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.ts$/.test(candidate);
}

export function verifyLockedInputs(manifest, backend, lock) {
  assert.deepEqual(manifest.workspaces, ["frontend", "backend"]);
  assert.equal(backend.name, "backend");
  assert.equal(lock.lockfileVersion, 3);
  assert(lock.packages && typeof lock.packages === "object" && !Array.isArray(lock.packages));
  const pins = { "@prisma/client": "6.19.3", prisma: "6.19.3", typescript: "5.9.3", "@redis/client": "6.3.0", "rate-limit-redis": "6.0.1" };
  for (const [name, version] of Object.entries(pins)) assert.equal(lock.packages?.[`node_modules/${name}`]?.version, version, "Reviewed native toolchain pin drift");
  assert.equal(lock.packages["node_modules/@prisma/client"].license, "Apache-2.0");
  assert.equal(lock.packages["node_modules/@redis/client"].license, "MIT");
  assert.equal(backend.dependencies["@redis/client"], "6.3.0");
  assert.equal(backend.dependencies["rate-limit-redis"], "6.0.1");
  assert.equal(lock.packages["node_modules/prisma"].license, "Apache-2.0");
  assert.equal(lock.packages["node_modules/@prisma/engines"].version, "6.19.3");
  assert.equal(lock.packages["node_modules/@prisma/engines"].license, "Apache-2.0");
  assert.equal(lock.packages["node_modules/typescript"].license, "Apache-2.0");
  assert.equal(lock.packages["node_modules/prisma"].devOptional, true);
  assert.equal(lock.packages["node_modules/typescript"].devOptional, true);
  for (const [location, item] of Object.entries(lock.packages)) {
    if (!location || location === "backend" || location === "frontend") continue;
    if (item.link) {
      assert((location === "node_modules/backend" && item.resolved === "backend") || (location === "node_modules/frontend" && item.resolved === "frontend"), "Undeclared local workspace dependency");
      continue;
    }
    assert.equal(typeof item.resolved, "string", "Dependency needs registry provenance");
    const url = new URL(item.resolved);
    assert(url.protocol === "https:" && url.hostname === "registry.npmjs.org" && !url.username && !url.password && !url.port && !url.search && !url.hash, "Only the approved public npm registry may supply packages");
    assert(/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(item.integrity ?? ""), "Locked SHA512 package integrity required");
  }
  return true;
}

export function verifyArtifactEntries(entries) {
  assert(Array.isArray(entries) && entries.length > 0);
  const seen = new Set();
  for (const item of entries) {
    assert(item && typeof item.path === "string" && ["file", "directory", "symlink"].includes(item.type));
    const value = item.path;
    assert(value && !value.startsWith("/") && !value.includes("\\") && !value.includes("\0") && value.split("/").every(part => part && part !== "." && part !== ".."), "Invalid artifact path");
    assert(!seen.has(value), "Duplicate artifact path"); seen.add(value);
    assert(value === "package.json" || value === "backend/package.json" || (item.type === "directory" && (value === "backend/dist" || /^backend\/dist\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+$/.test(value))) || /^backend\/dist\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.js$/.test(value) || value === "node_modules" || value.startsWith("node_modules/"), "Unexpected application artifact");
    assert(!blockedPackages.test(value) && !/(?:^|\/)\.bin(?:\/|$)|\.dll(?:\.node)?$|(?:^|\/)\.env(?:\.|$)|(?:^|\/)(?:\.cache|\.git|uploads)(?:\/|$)/i.test(value), "CLI, Windows engine or private data in artifact");
    if (item.type === "symlink") assert(value === "node_modules/backend" && item.linkTarget === "../backend", "Only the backend workspace link is permitted");
    else assert(item.linkTarget === undefined, "Link metadata on a regular artifact");
  }
  for (const expected of ["package.json", "backend/package.json", "backend/dist/server.js", "node_modules/@prisma/client/package.json", "node_modules/@prisma/client/LICENSE", "node_modules/.prisma/client/index.js", "node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node", "node_modules/@redis/client/package.json", "node_modules/@redis/client/LICENSE"])
    assert(entries.some(item => item.path === expected && item.type === "file"), "Required native runtime file/notice missing");
  return true;
}

export function verifyBuildContract(source, ignoreSource) {
  const parsed = instructions(source);
  assert.deepEqual(parsed.filter(item => item.kind === "FROM").map(item => item.value), [
    `${trustImage} AS ca-trust`, `${nodeImage} AS node-toolchain`, `${debianImage} AS runtime-base`,
    "runtime-base AS build-base", "build-base AS builder", "build-base AS production-dependencies", "runtime-base AS runtime",
  ], "Immutable stage graph drift");
  assert.equal(parsed[0].kind, "FROM"); assert.equal(parsed[1].kind, "FROM"); assert.equal(parsed[2].kind, "FROM", "Passive trust/toolchain stages must execute nothing");
  const values = kind => parsed.filter(item => item.kind === kind).map(item => item.value);
  assert.deepEqual(values("SHELL"), ['["/bin/sh", "-ec"]']);
  assert.deepEqual(values("USER"), ["0:0", "10001:10001"]);
  assert.deepEqual(values("WORKDIR"), ["/app", "/app/backend"]);
  assert.deepEqual(values("ENV"), ["NODE_ENV=production PORT=4000 UPLOADS_ROOT=/var/lib/university-project/uploads"]);
  assert.deepEqual(values("STOPSIGNAL"), ["SIGTERM"]);
  assert.deepEqual(values("ENTRYPOINT"), ['["/usr/local/bin/node"]']);
  assert.deepEqual(values("CMD"), ['["/app/backend/dist/server.js"]']);
  assert.equal(values("LABEL").length, 1);
  assert(values("LABEL")[0].includes('org.opencontainers.image.licenses="NOASSERTION"'));
  const copies = values("COPY");
  assert.deepEqual(copies.filter(item => !item.startsWith("--from=")), hostCopies, "Host-copy boundary drift");
  assert.deepEqual(copies.filter(item => item.startsWith("--from=")), stageCopies, "Stage-copy boundary drift");
  const finalStart = parsed.findIndex(item => item.kind === "FROM" && item.value === "runtime-base AS runtime");
  const final = parsed.slice(finalStart);
  assert(final.filter(item => item.kind === "COPY").every(item => item.value.startsWith("--from=production-dependencies ")), "Final image cannot take host/toolchain/source input");
  const rules = ignoreSource.replace(/\r\n/g, "\n").split("\n").map(line => line.trim()).filter(line => line && !line.startsWith("#"));
  assert.deepEqual(rules, contextRules, "Context allow-list drift");
  const runs = values("RUN"); assert.equal(runs.length, 8);
  assert.deepEqual(runs.map(value => createHash("sha256").update(value).digest("hex")), reviewedRunHashes, "Unreviewed shell-body change");
  for (const value of runs) {
    assert(value.startsWith("set -eu;"));
    assert(!/\|\|\s*(?:true|:)(?:\s|;|$)|\bset\s+\+[a-z]*e\b/.test(value), "Failure masking forbidden");
    assert(!/\b(?:migrate|seed|db\s+push|psql|curl|wget|git\s+clone|npx|sudo|eval)\b/.test(value), "Undeclared tool/database action");
  }
  assert(!/\b(?:DATABASE_URL|PASSWORD|JWT_[A-Z_]*|MFA_ENCRYPTION_KEY|GH_TOKEN|NPM_TOKEN|PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING)\b/.test(parsed.map(item => item.value).join("\n")), "Build secret or checksum-bypass channel forbidden");
  const apt = runs[0];
  for (const value of ["714d457d580922dbf1d0be8bd35ba236a842b50b0072ae791582a19adef772a5", "e85e1bcad3a915dc7e6f41412bc5bdeba275cadd817896ea0451f2140a93967c", "sha256sum --check --status", "= amd64", "https://deb.debian.org/debian", "https://security.debian.org/debian-security", "Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg", 'Acquire::https::Verify-Peer "true"', 'Acquire::https::Verify-Host "true"', 'Acquire::Check-Valid-Until "true"', 'Acquire::AllowInsecureRepositories "false"', 'APT::Get::AllowUnauthenticated "false"', "APT::Update::Error-Mode=any", "ca-certificates=20250419~deb12u1", "libstdc++6=12.2.0-14+deb12u1", "libssl3=3.0.22-1~deb12u1", "openssl=3.0.22-1~deb12u1", "dpkg-query -W", "common-licenses/GPL-2", "common-licenses/MPL-2.0"])
    assert(apt.includes(value), "Reviewed trust/package/notice control missing");
  assert(apt.indexOf("sha256sum --check --status") < apt.indexOf("apt-get update"));
  const perlMetadata = apt.indexOf("apt-cache show perl-base=5.36.0-7+deb12u4");
  assert(perlMetadata > apt.indexOf("apt-get update") && perlMetadata < apt.indexOf("apt-get install"), "Patch archive metadata must be authenticated and checked before install");
  for (const marker of ["perl-base=5.36.0-7+deb12u4", "d7d1943aec9597629bf73075efcc5ef6dc9bda96d78e80d843156ecd448478b8", "sed -n 's/^SHA256: //p'", "test \"$(dpkg-query -W -f='${Version}' perl-base)\" = 5.36.0-7+deb12u4;", "test -s /usr/share/doc/perl-base/copyright;", "cp /usr/share/doc/perl-base/copyright /usr/local/share/university-project/licenses/perl-base-copyright;"])
    assert(apt.includes(marker), "Exact signed OS patch and genuine license evidence required");
  assert(runs[1].includes(nodeNotice) && runs[1].includes("= v24.22.1") && runs[1].includes("ldd /usr/local/bin/node") && runs[1].includes("! grep -q 'not found'"));
  assert(runs[1].includes(`${nodeBinary}  /usr/local/bin/node`) && runs[1].includes("sha256sum --check --status"), "Reviewed patched Node binary identity required");
  assert(runs[2].includes("= 11.19.1") && runs[2].includes("--validate-lock /app"));
  for (const index of [3, 5]) for (const flag of ["npm-cli.js ci", "--workspace backend", "--include-workspace-root=false", "--ignore-scripts", "--no-fund", "--audit=false", "--registry=https://registry.npmjs.org"])
    assert(runs[index].includes(flag), "Locked install policy missing");
  assert(runs[3].includes("--include=dev"));
  for (const marker of ["PRISMA_GENERATE_SKIP_AUTOINSTALL=true", "CHECKPOINT_DISABLE=1", "generate --schema backend/prisma/schema.prisma", "tsc -p backend/tsconfig.json", "libquery_engine-debian-openssl-3.0.x.so.node", "ldd", "! grep -q 'not found'"])
    assert(runs[4].includes(marker), "Explicit native build/linkage control missing");
  for (const marker of ["--omit=dev --omit=optional", "--bin-links=false", "test ! -e node_modules/prisma", "test ! -e node_modules/typescript", "test ! -e node_modules/.bin", "npm-cli.js audit", "npm-audit-production.json", "npm-installed-production.json", "source-lock.sha256"])
    assert(runs[5].includes(marker), "Production dependency/audit isolation missing");
  for (const marker of ["verify-runtime-dependencies.mjs --mode runtime --runtime-root /app --component backend", "--artifact-root /app", "runtime-files.sha256"])
    assert(runs[6].includes(marker), "Real artifact gate required in recipe");
  assert(runs[6].includes(redisNotice) && runs[6].includes("= 6.3.0") && runs[6].includes("node_modules/@redis/client/LICENSE") && runs[6].includes("sha256sum --check --status"), "Redis version and genuine notice required before payload hashing");
  assert(runs[6].indexOf("node_modules/@redis/client/LICENSE") < runs[6].indexOf("runtime-files.sha256"));
  assert(runs[7].includes(redisNotice) && runs[7].includes("node_modules/@redis/client/LICENSE") && runs[7].includes("third-party-notices.md"), "Final Redis notice and provenance required");
  for (const marker of ["! getent passwd 10001", "! getent group 10001", "chmod 0750", "chown 10001:10001", "test ! -e /usr/local/lib/node_modules", "test ! -e /app/backend/src", "test ! -e /app/backend/prisma", "test ! -e /app/backend/.env", "test ! -e /app/frontend", "test ! -e /app/build-tools", "sha256sum --check --status", "Prisma.prismaVersion.client", "ldd", "! grep -q 'not found'"])
    assert(runs[7].includes(marker), "Final runtime boundary/check missing");
  return true;
}

async function json(file) { return JSON.parse(await readFile(file, "utf8")); }

async function inspectPayload(directory) {
  const entries = [{ path: "package.json", type: "file" }, { path: "backend/package.json", type: "file" }];
  for (const file of ["package.json", "backend/package.json"]) assert((await lstat(resolve(directory, file))).isFile());
  const walk = async relative => {
    const absolute = resolve(directory, relative); const metadata = await lstat(absolute);
    if (metadata.isSymbolicLink()) { entries.push({ path: relative, type: "symlink", linkTarget: await readlink(absolute) }); return; }
    if (metadata.isFile()) { entries.push({ path: relative, type: "file" }); return; }
    assert(metadata.isDirectory(), "Unsupported runtime file type");
    assert((await realpath(absolute)).startsWith(`${directory}/`), "Artifact containment failed");
    entries.push({ path: relative, type: "directory" });
    for (const name of await readdir(absolute)) await walk(`${relative}/${name}`);
  };
  await walk("node_modules"); await walk("backend/dist");
  verifyArtifactEntries(entries);
  const client = await json(resolve(directory, "node_modules/@prisma/client/package.json"));
  assert.equal(client.version, "6.19.3"); assert.equal(client.license, "Apache-2.0");
  const redis = await json(resolve(directory, "node_modules/@redis/client/package.json"));
  assert.equal(redis.version, "6.3.0"); assert.equal(redis.license, "MIT");
  verifyRedisNotice(await readFile(resolve(directory, "node_modules/@redis/client/LICENSE")));
  return { status: "native_payload_boundary_passed", entries: entries.length, scope: "production dependency/dist payload, not image OS/CVE/startup/whole-filesystem acceptance" };
}

export async function selfTest() {
  const source = await readFile(resolve(root, "infra/scalability/Backend.Dockerfile"), "utf8");
  const ignore = await readFile(resolve(root, "infra/scalability/Backend.Dockerfile.dockerignore"), "utf8");
  verifyBuildContract(source, ignore); let checks = 1;
  verifyBuildContract(source.replace(/\r?\n/g, "\r\n"), ignore.replace(/\r?\n/g, "\r\n")); checks++;
  const sourceChanges = [
    ["mutable Node", text => text.replace(nodeImage, "node:24-bookworm-slim")],
    ["pre-security Node carrier", text => text.replace(nodeImage, "node:24.21.0-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20")],
    ["wrong security carrier digest", text => text.replace(nodeImage, "node:24.22.1-bookworm-slim@sha256:" + "0".repeat(64))],
    ["old Node version check", text => text.replace("= v24.22.1", "= v24.21.0")],
    ["missing Node version check", text => text.replace('test "$(node --version)" = v24.22.1;', "")],
    ["wrong patched Node bytes", text => text.replace(nodeBinary, "0".repeat(64))],
    ["missing patched Node hash", text => text.replace(`      '${nodeBinary}  /usr/local/bin/node' \\\n`, "")],
    ["old npm check", text => text.replace("= 11.19.1", "= 11.19.0")],
    ["mutable Debian", text => text.replace(debianImage, "debian:bookworm-slim")],
    ["mutable CA", text => text.replace(trustImage, "buildpack-deps:bookworm-curl")],
    ["executed carrier", text => text.replace(`${nodeImage} AS node-toolchain`, `${nodeImage} AS node-toolchain\nRUN set -eu; true`)],
    ["host source in final", text => text.replace("--from=production-dependencies /app/backend/dist /app/backend/dist", "backend/dist /app/backend/dist")],
    ["Windows client", text => text.replace("--from=builder /app/node_modules/.prisma/client /app/node_modules/.prisma/client", "node_modules/.prisma/client /app/node_modules/.prisma/client")],
    ["whole host", text => `${text}\nCOPY . /app\n`],
    ["remote ADD", text => `${text}\nADD https://example.invalid/archive /app\n`],
    ["secret arg", text => `${text}\nARG DATABASE_URL\n`],
    ["secret environment", text => `${text}\nENV NPM_TOKEN=fake\n`],
    ["unchecked scripts", text => text.replaceAll("--ignore-scripts", "")],
    ["floating install", text => text.replaceAll("npm-cli.js ci", "npm-cli.js install")],
    ["full production peers", text => text.replaceAll("--omit=optional", "")],
    ["production build tools", text => text.replaceAll("--omit=dev", "")],
    ["production bin links", text => text.replace("--bin-links=false", "")],
    ["optional CLI gate missing", text => text.replace("test ! -e node_modules/prisma;", "")],
    ["unchecked lock", text => text.replace("--validate-lock /app", "--unknown")],
    ["unapproved registry", text => text.replaceAll("https://registry.npmjs.org", "https://example.invalid")],
    ["missing generation", text => text.replace("generate --schema backend/prisma/schema.prisma", "validate --schema backend/prisma/schema.prisma")],
    ["autoinstall enabled", text => text.replace("PRISMA_GENERATE_SKIP_AUTOINSTALL=true", "")],
    ["missing compile", text => text.replace("tsc -p backend/tsconfig.json", "tsc --version")],
    ["failed audit masked", text => text.replace("> /out/provenance/npm-audit-production.json;", "> /out/provenance/npm-audit-production.json || true;")],
    ["missing production audit", text => text.replace("npm-cli.js audit", "npm-cli.js view")],
    ["missing known chain gate", text => text.replace("verify-runtime-dependencies.mjs --mode runtime --runtime-root /app --component backend", "unknown.mjs")],
    ["missing native payload gate", text => text.replace("--artifact-root /app", "--unknown")],
    ["TLS verification off", text => text.replace('Verify-Peer "true"', 'Verify-Peer "false"')],
    ["unsigned repository", text => text.replaceAll("Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg", "Trusted: yes")],
    ["floating TLS package", text => text.replace("libssl3=3.0.22-1~deb12u1", "libssl3")],
    ["old perl patch", text => text.replaceAll("5.36.0-7+deb12u4", "5.36.0-7+deb12u3")],
    ["floating perl patch", text => text.replaceAll("perl-base=5.36.0-7+deb12u4", "perl-base")],
    ["patch archive mismatch", text => text.replace("d7d1943aec9597629bf73075efcc5ef6dc9bda96d78e80d843156ecd448478b8", "0".repeat(64))],
    ["installed patch not checked", text => text.replace("test \"$(dpkg-query -W -f='${Version}' perl-base)\" = 5.36.0-7+deb12u4;", "")],
    ["genuine patch notice omitted", text => text.replace("cp /usr/share/doc/perl-base/copyright /usr/local/share/university-project/licenses/perl-base-copyright;", "")],
    ["bootstrap changed", text => text.replace("714d457d580922dbf1d0be8bd35ba236a842b50b0072ae791582a19adef772a5", "0".repeat(64))],
    ["Node notice changed", text => text.replace(nodeNotice, "0".repeat(64))],
    ["Redis notice missing", text => text.replace("COPY third_party/licenses/redis-client-6.3.0-LICENSE /app/node_modules/@redis/client/LICENSE", "")],
    ["Redis provenance missing", text => text.replace("COPY third_party/README.md /out/provenance/third-party-notices.md", "")],
    ["Redis notice altered", text => text.replaceAll(redisNotice, "0".repeat(64))],
    ["Redis notice final check missing", text => text.replace("test -s /usr/local/share/university-project/provenance/third-party-notices.md;", "")],
    ["native linkage not proved", text => text.replaceAll("! grep -q 'not found'", "true")],
    ["root runtime", text => text.replace("USER 10001:10001", "USER 0:0")],
    ["shell entrypoint", text => text.replace('ENTRYPOINT ["/usr/local/bin/node"]', "ENTRYPOINT node")],
    ["prod scanner bypass setting", text => `${text}\nENV UPLOAD_SCAN_REQUIRED=false\n`],
    ["missing graceful signal", text => text.replace("STOPSIGNAL SIGTERM", "STOPSIGNAL SIGKILL")],
    ["parser directive", text => `# syntax=unreviewed:latest\n${text}`],
    ["heredoc", text => `${text}\nRUN <<EOF\ntrue\nEOF\n`],
    ["unclosed continuation", text => `${text}\nRUN true \\`],
    ["extra command preserving old markers", text => text.replace("node build-tools/verify-backend-build-contracts.mjs --validate-lock /app", "node build-tools/verify-backend-build-contracts.mjs --validate-lock /app; node -e 'console.log(1)'")],
  ];
  for (const [name, mutate] of sourceChanges) {
    const changed = mutate(source); assert.notEqual(changed, source, "Negative mutation failed");
    assert.throws(() => verifyBuildContract(changed, ignore), { code: "ERR_ASSERTION" }, name); checks++;
  }
  for (const changed of ["", `${ignore}\n!backend/.env\n`, ignore.replace("**", "*"), `${ignore}\n!backend/**\n`]) {
    assert.throws(() => verifyBuildContract(source, changed), { code: "ERR_ASSERTION" }); checks++;
  }
  for (const candidate of ["package.json", "package-lock.json", "backend/package.json", "frontend/package.json", "backend/prisma/schema.prisma", "backend/src/server.ts", "backend/src/modules/auth/services/auth.service.ts", "backend/src/types/express.d.ts", "scripts/scalability/verify-runtime-dependencies.mjs", "third_party/README.md", "third_party/licenses/redis-client-6.3.0-LICENSE"]) {
    assert(contextAllows(candidate)); checks++;
  }
  for (const candidate of [".env", "backend/.env", ".git/config", ".cache/private/fixture.json", "node_modules/@prisma/client/package.json", "backend/uploads/proof.pdf", "backend/dist/server.js", "backend/scripts/authorize-mfa-enrollment.ts", "backend/prisma/migrations/history.sql", "backend/prisma/seed.ts", "frontend/.next/server/page.js", "backend/src/private.env", "backend/src/private.json", "backend/src/.env", "backend/src/nested/node_modules/private.ts"]) {
    assert(!contextAllows(candidate)); checks++;
  }
  for (const candidate of ["../backend/src/server.ts", "/backend/src/server.ts", "backend\\src\\server.ts", "backend/src/../private.ts", "backend/src//server.ts", "backend/src/secret\0.ts"]) {
    assert.throws(() => contextAllows(candidate), { code: "ERR_ASSERTION" }); checks++;
  }
  const manifest = await json(resolve(root, "package.json")); const backend = await json(resolve(root, "backend/package.json")); const lock = await json(resolve(root, "package-lock.json"));
  verifyLockedInputs(manifest, backend, lock); checks++;
  const notice = await readFile(resolve(root, "third_party/licenses/redis-client-6.3.0-LICENSE"));
  verifyRedisNotice(notice); checks++;
  for (const bytes of [Buffer.alloc(0), Buffer.alloc(1074), Buffer.concat([notice, Buffer.from("\n")]), Buffer.from(notice.toString().replace("MIT", "BSD"))]) {
    assert.throws(() => verifyRedisNotice(bytes), { code: "ERR_ASSERTION" }); checks++;
  }
  for (const candidate of ["third_party/.env", "third_party/licenses/other-LICENSE", "third_party/licenses/redis-client-6.3.0-LICENSE.bak", "third_party/other.md"]) { assert(!contextAllows(candidate)); checks++; }
  for (const mutate of [copy => { copy.packages["node_modules/@redis/client"].version = "6.3.1"; }, copy => { copy.packages["node_modules/@redis/client"].license = "Unknown"; }]) {
    const copy = structuredClone(lock); mutate(copy); assert.throws(() => verifyLockedInputs(manifest, backend, copy), { code: "ERR_ASSERTION" }); checks++;
  }
  for (const mutate of [copy => { copy.packages["node_modules/prisma"].version = "6.19.2"; }, copy => { copy.packages["node_modules/prisma"].devOptional = false; }, copy => { copy.packages["node_modules/@prisma/client"].license = "Unknown"; }, copy => { copy.packages["node_modules/express"].resolved = "https://example.invalid/package.tgz"; }, copy => { copy.packages["node_modules/express"].resolved = "https://fake:fake@registry.npmjs.org/package.tgz"; }, copy => { copy.packages["node_modules/express"].integrity = "sha1-fake"; }, copy => { copy.packages["node_modules/express"] = { link: true, resolved: "../../owner" }; }, copy => { copy.packages["node_modules/backend"].resolved = "../owner"; }]) {
    const copy = structuredClone(lock); mutate(copy); assert.throws(() => verifyLockedInputs(manifest, backend, copy), { code: "ERR_ASSERTION" }); checks++;
  }
  const good = ["package.json", "backend/package.json", "backend/dist/server.js", "node_modules/@prisma/client/package.json", "node_modules/@prisma/client/LICENSE", "node_modules/.prisma/client/index.js", "node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node", "node_modules/@redis/client/package.json", "node_modules/@redis/client/LICENSE"].map(value => ({ path: value, type: "file" }));
  verifyArtifactEntries(good); checks++;
  verifyArtifactEntries([...good, { path: "node_modules/backend", type: "symlink", linkTarget: "../backend" }]); checks++;
  for (const value of ["backend/.env", "backend/src/server.ts", "backend/scripts/seed.ts", "backend/prisma/migrations/m.sql", "frontend/package.json", "build-tools/gate.mjs", "node_modules/prisma/package.json", "node_modules/typescript/package.json", "node_modules/.bin/prisma", "node_modules/braces/package.json", "node_modules/@prisma/engines/package.json", "node_modules/.prisma/client/query_engine-windows.dll.node", "node_modules/safe/.env", "../outside/file.js"]) {
    assert.throws(() => verifyArtifactEntries([...good, { path: value, type: "file" }]), { code: "ERR_ASSERTION" }); checks++;
  }
  for (const extra of [{ path: "node_modules/escape", type: "symlink", linkTarget: "/outside" }, { path: "node_modules/backend", type: "symlink", linkTarget: "../../owner" }, { path: "node_modules/x", type: "socket" }, { path: "node_modules/x", type: "file", linkTarget: "../backend" }, good[0]]) {
    assert.throws(() => verifyArtifactEntries([...good, extra]), { code: "ERR_ASSERTION" }); checks++;
  }
  for (const missing of good) { assert.throws(() => verifyArtifactEntries(good.filter(item => item !== missing)), { code: "ERR_ASSERTION" }); checks++; }
  console.log(JSON.stringify({ status: "passed", checks, scope: "pure source/context/artifact/lock contracts", nativeImageBuilt: false, databaseConnections: 0, applicationProcessesSpawned: 0, capacityMeasured: false }));
}

async function main() {
  if (process.argv.length === 2) { await selfTest(); return; }
  assert.equal(process.argv.length, 4);
  assert(process.platform === "linux" && process.arch === "x64" && process.argv[3] === "/app", "Image-stage modes require the isolated native /app build root");
  assert.equal(await realpath("/app"), "/app");
  if (process.argv[2] === "--validate-lock") {
    verifyLockedInputs(await json("/app/package.json"), await json("/app/backend/package.json"), await json("/app/package-lock.json"));
    console.log(JSON.stringify({ status: "reviewed_native_lock_inputs_passed" })); return;
  }
  assert.equal(process.argv[2], "--artifact-root");
  console.log(JSON.stringify(await inspectPayload("/app")));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch(() => { console.error("Backend build boundary verification failed; configuration and dependency contents suppressed."); process.exitCode = 1; });
}
