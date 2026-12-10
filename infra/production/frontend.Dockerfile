# Single-server production frontend: Next.js standalone server on port 3000.
# Build from the repository root, with the public API URL of the deployed site:
#   docker build -f infra/production/frontend.Dockerfile \
#     --build-arg NEXT_PUBLIC_API_BASE_URL=https://example.org/api -t mu-frontend:launch .
FROM node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205 AS node-base
SHELL ["/bin/sh", "-ec"]
RUN test "$(dpkg --print-architecture)" = amd64; test "$(node --version)" = v24.22.1

FROM node-base AS builder
# Inlined into client bundles and the proxy at build time; required, no default.
ARG NEXT_PUBLIC_API_BASE_URL
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL} NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production
RUN case "$NEXT_PUBLIC_API_BASE_URL" in https://*/api) ;; *) echo "NEXT_PUBLIC_API_BASE_URL must be https://<host>/api" >&2; exit 1;; esac
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json
RUN npm ci --workspace frontend --include-workspace-root=false --include=dev \
      --ignore-scripts --no-fund --audit=false --registry=https://registry.npmjs.org; \
    test "$(node -p 'require("next/package.json").version')" = 16.5.1
COPY frontend ./frontend
RUN cd frontend && node ../node_modules/next/dist/bin/next build; \
    test -s .next/standalone/frontend/server.js; \
    test -d .next/static

FROM node-base AS runtime
RUN DEBIAN_FRONTEND=noninteractive apt-get update -o APT::Update::Error-Mode=any; \
    DEBIAN_FRONTEND=noninteractive apt-get upgrade --yes --no-install-recommends; \
    rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
      /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*
ARG NEXT_PUBLIC_API_BASE_URL
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 \
    NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL}
WORKDIR /app
# Root owns the application files; the server runs as the image's unprivileged node user.
COPY --from=builder /app/frontend/.next/standalone ./
COPY --from=builder /app/frontend/.next/static ./frontend/.next/static
COPY --from=builder /app/frontend/public ./frontend/public
RUN test ! -e /app/frontend/.env.local; test ! -e /app/frontend/src; test ! -e /usr/local/bin/npm
USER node:node
EXPOSE 3000
STOPSIGNAL SIGTERM
CMD ["node", "frontend/server.js"]
