# Native Linux build only. This image never migrates, seeds or contacts a DB.
# Passive official stages supply checked trust and the exact Node toolchain.
FROM buildpack-deps:bookworm-curl@sha256:a74523d7cca2436f4e3b6f5e47049d1830efbf473c33ebdf5a666f6f77425ebf AS ca-trust
# Vendor 2026-10-21 security release; index and amd64 carrier verified 2026-10-27.
FROM node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205 AS node-toolchain

FROM debian:bookworm-slim@sha256:7c7b2c966bc9ee8cedfeef67e0e279108992c77681fa595db4a9d65c06ccc587 AS runtime-base
SHELL ["/bin/sh", "-ec"]
USER 0:0

COPY --from=ca-trust /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=ca-trust /usr/share/doc/ca-certificates/copyright /usr/local/share/university-project/licenses/bootstrap-ca-copyright
RUN set -eu; \
    test "$(dpkg --print-architecture)" = amd64; \
    printf '%s\n' \
      '714d457d580922dbf1d0be8bd35ba236a842b50b0072ae791582a19adef772a5  /etc/ssl/certs/ca-certificates.crt' \
      'e85e1bcad3a915dc7e6f41412bc5bdeba275cadd817896ea0451f2140a93967c  /usr/local/share/university-project/licenses/bootstrap-ca-copyright' \
      | sha256sum --check --status; \
    rm -f /etc/apt/sources.list /etc/apt/sources.list.d/*; \
    printf '%s\n' \
      'Types: deb' 'URIs: https://deb.debian.org/debian' \
      'Suites: bookworm bookworm-updates' 'Components: main' \
      'Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg' '' \
      'Types: deb' 'URIs: https://security.debian.org/debian-security' \
      'Suites: bookworm-security' 'Components: main' \
      'Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg' \
      > /etc/apt/sources.list.d/debian.sources; \
    printf '%s\n' \
      'Acquire::https::Timeout "30";' 'Acquire::Retries "2";' \
      'Acquire::https::Verify-Peer "true";' 'Acquire::https::Verify-Host "true";' \
      'Acquire::Check-Valid-Until "true";' 'Acquire::AllowInsecureRepositories "false";' \
      'APT::Get::AllowUnauthenticated "false";' \
      > /etc/apt/apt.conf.d/99verified-backend; \
    apt-get update -o APT::Update::Error-Mode=any; \
    test "$(apt-cache show perl-base=5.36.0-7+deb12u4 | sed -n 's/^SHA256: //p')" \
      = d7d1943aec9597629bf73075efcc5ef6dc9bda96d78e80d843156ecd448478b8; \
    DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends \
      ca-certificates=20250419~deb12u1 \
      libstdc++6=12.2.0-14+deb12u1 \
      libssl3=3.0.22-1~deb12u1 \
      openssl=3.0.22-1~deb12u1 \
      perl-base=5.36.0-7+deb12u4; \
    test "$(dpkg-query -W -f='${Version}' perl-base)" = 5.36.0-7+deb12u4; \
    test -s /usr/share/doc/perl-base/copyright; \
    cp /usr/share/doc/perl-base/copyright /usr/local/share/university-project/licenses/perl-base-copyright; \
    mkdir -p /usr/local/share/university-project/provenance; \
    dpkg-query -W -f='${binary:Package}\t${Version}\t${Architecture}\n' \
      > /usr/local/share/university-project/provenance/runtime-os-packages.tsv; \
    cp --parents /usr/share/common-licenses/GPL-2 /usr/share/common-licenses/MPL-2.0 \
      /usr/local/share/university-project/licenses/; \
    rm -rf /var/lib/apt/lists/*

COPY --from=node-toolchain /usr/local/bin/node /usr/local/bin/node
COPY --from=node-toolchain /usr/local/LICENSE /usr/local/share/university-project/licenses/node-LICENSE
RUN set -eu; \
    test "$(node --version)" = v24.22.1; \
    printf '%s\n' \
      'e32e2d16081cf644f88392934288086e7662529d0d43277c34f7aad2207cfafb  /usr/local/bin/node' \
      '5888dbb9a1d2b18f2c3e6c5f6af1b39de658372b402a0577b002777f14c62ace  /usr/local/share/university-project/licenses/node-LICENSE' \
      | sha256sum --check --status; \
    ldd /usr/local/bin/node > /usr/local/share/university-project/provenance/node-linkage.txt; \
    ! grep -q 'not found' /usr/local/share/university-project/provenance/node-linkage.txt; \
    node --version > /usr/local/share/university-project/provenance/node-version.txt; \
    sha256sum /usr/local/bin/node > /usr/local/share/university-project/provenance/node-binary.sha256

# npm exists only in build stages, copied from the immutable Node image.
FROM runtime-base AS build-base
COPY --from=node-toolchain /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json
COPY scripts/scalability/verify-backend-build-contracts.mjs scripts/scalability/verify-runtime-dependencies.mjs ./build-tools/
RUN set -eu; \
    test "$(node /usr/local/lib/node_modules/npm/bin/npm-cli.js --version)" = 11.19.1; \
    node build-tools/verify-backend-build-contracts.mjs --validate-lock /app

FROM build-base AS builder
RUN set -eu; \
    node /usr/local/lib/node_modules/npm/bin/npm-cli.js ci \
      --workspace backend --include-workspace-root=false --include=dev \
      --ignore-scripts --no-fund --audit=false --registry=https://registry.npmjs.org; \
    test "$(node -p 'require("./node_modules/prisma/package.json").version')" = 6.19.3; \
    test "$(node -p 'require("./node_modules/@prisma/client/package.json").version')" = 6.19.3; \
    test "$(node -p 'require("./node_modules/typescript/package.json").version')" = 5.9.3
COPY tsconfig.base.json ./tsconfig.base.json
COPY backend/tsconfig.json ./backend/tsconfig.json
COPY backend/prisma/schema.prisma ./backend/prisma/schema.prisma
COPY backend/src ./backend/src
RUN set -eu; \
    PRISMA_HIDE_UPDATE_MESSAGE=true CHECKPOINT_DISABLE=1 PRISMA_GENERATE_SKIP_AUTOINSTALL=true \
      node node_modules/prisma/build/index.js generate --schema backend/prisma/schema.prisma; \
    node node_modules/typescript/bin/tsc -p backend/tsconfig.json; \
    test -s backend/dist/server.js; \
    test -s node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node; \
    ldd node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node > /tmp/prisma-linkage.txt; \
    ! grep -q 'not found' /tmp/prisma-linkage.txt

FROM build-base AS production-dependencies
# Omit optional peers as well: the lock marks Prisma CLI and TS devOptional.
# Failure to exclude them is an artifact-gate failure, never a blind deletion.
RUN set -eu; \
    node /usr/local/lib/node_modules/npm/bin/npm-cli.js ci \
      --workspace backend --include-workspace-root=false --omit=dev --omit=optional \
      --ignore-scripts --bin-links=false --no-fund --audit=false --registry=https://registry.npmjs.org; \
    test ! -e node_modules/prisma; test ! -e node_modules/typescript; \
    test ! -e node_modules/tsx; test ! -e node_modules/.bin; \
    mkdir -p /out/provenance; \
    node /usr/local/lib/node_modules/npm/bin/npm-cli.js audit \
      --workspace backend --include-workspace-root=false --omit=dev --omit=optional \
      --json --registry=https://registry.npmjs.org > /out/provenance/npm-audit-production.json; \
    node /usr/local/lib/node_modules/npm/bin/npm-cli.js ls \
      --workspace backend --include-workspace-root=false --omit=dev --omit=optional \
      --all --json > /out/provenance/npm-installed-production.json; \
    node /usr/local/lib/node_modules/npm/bin/npm-cli.js --version > /out/provenance/npm-build-version.txt; \
    sha256sum package-lock.json > /out/provenance/source-lock.sha256
COPY --from=builder /app/node_modules/.prisma/client /app/node_modules/.prisma/client
COPY --from=builder /app/backend/dist /app/backend/dist
COPY --from=builder /app/node_modules/@prisma/engines/LICENSE /out/licenses/prisma-engine-LICENSE
# The official Redis-client tarball omits its genuine upstream MIT notice.
COPY third_party/licenses/redis-client-6.3.0-LICENSE /app/node_modules/@redis/client/LICENSE
COPY third_party/README.md /out/provenance/third-party-notices.md
RUN set -eu; \
    test "$(node -p 'require("./node_modules/@redis/client/package.json").version')" = 6.3.0; \
    printf '%s\n' \
      'a57b250a5bf03d7afe55b74063313f2adb7b00d546c0ab149a89398333fe3cc8  node_modules/@redis/client/LICENSE' \
      | sha256sum --check --status; \
    node build-tools/verify-runtime-dependencies.mjs --mode runtime --runtime-root /app --component backend \
      > /out/provenance/known-dev-chain-boundary.json; \
    node build-tools/verify-backend-build-contracts.mjs --artifact-root /app \
      > /out/provenance/backend-artifact-boundary.json; \
    find node_modules backend/dist -type f -print0 > /tmp/runtime-files.unsorted; \
    LC_ALL=C sort -z /tmp/runtime-files.unsorted > /tmp/runtime-files.sorted; \
    xargs -0 sha256sum < /tmp/runtime-files.sorted > /out/provenance/runtime-files.sha256

FROM runtime-base AS runtime
WORKDIR /app/backend
# Root owns immutable application files. Only private evidence storage is writable.
COPY --from=production-dependencies /app/node_modules /app/node_modules
COPY --from=production-dependencies /app/backend/dist /app/backend/dist
COPY --from=production-dependencies /app/backend/package.json /app/backend/package.json
COPY --from=production-dependencies /app/package.json /app/package.json
COPY --from=production-dependencies /out/provenance /usr/local/share/university-project/provenance
COPY --from=production-dependencies /out/licenses /usr/local/share/university-project/licenses
RUN set -eu; \
    ! getent passwd 10001; ! getent group 10001; \
    ! getent passwd university; ! getent group university; \
    printf '%s\n' 'university:x:10001:' >> /etc/group; \
    printf '%s\n' 'university:x:10001:10001:University backend:/nonexistent:/usr/sbin/nologin' >> /etc/passwd; \
    mkdir -p /var/lib/university-project/uploads; \
    chmod 0750 /var/lib/university-project/uploads; \
    chown 10001:10001 /var/lib/university-project/uploads; \
    test ! -e /usr/local/lib/node_modules; test ! -e /usr/local/bin/npm; \
    test ! -e /usr/local/bin/yarn; test ! -e /usr/local/bin/corepack; \
    test ! -e /app/backend/src; test ! -e /app/backend/scripts; \
    test ! -e /app/backend/prisma; test ! -e /app/backend/.env; \
    test ! -e /app/frontend; test ! -e /app/build-tools; \
    cd /app; sha256sum --check --status /usr/local/share/university-project/provenance/runtime-files.sha256; \
    printf '%s\n' \
      'a57b250a5bf03d7afe55b74063313f2adb7b00d546c0ab149a89398333fe3cc8  node_modules/@redis/client/LICENSE' \
      | sha256sum --check --status; \
    test -s /usr/local/share/university-project/provenance/third-party-notices.md; \
    node -e 'const {Prisma}=require("@prisma/client"); if(Prisma.prismaVersion.client!=="6.19.3") process.exit(1);'; \
    ldd node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node \
      > /usr/local/share/university-project/provenance/prisma-linkage.txt; \
    ! grep -q 'not found' /usr/local/share/university-project/provenance/prisma-linkage.txt

ENV NODE_ENV=production PORT=4000 UPLOADS_ROOT=/var/lib/university-project/uploads
LABEL org.opencontainers.image.title="University-project native backend" \
      org.opencontainers.image.version="0.1.0" \
      org.opencontainers.image.licenses="NOASSERTION" \
      org.opencontainers.image.description="Pinned native backend; genuine Node, Debian and npm notices retained. Local verification required."
USER 10001:10001
STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/local/bin/node"]
CMD ["/app/backend/dist/server.js"]
