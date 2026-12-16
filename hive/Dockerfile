# Hive in one image: the server, the web app it serves, and the Bridge file it hands out.
#   docker build -t hive .                       (from the hive/ folder)
#   docker run -p 4100:4100 -v hive-data:/data -e HIVE_ORIGIN=http://localhost:4100 hive
# Data (database, instance key, backups) lives in /data. Keep that volume and you keep your Hive.

ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-bookworm-slim AS build
# better-sqlite3 compiles from source when no ready-made build matches.
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends python3 make g++ ca-certificates >/dev/null && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/bridge/package.json apps/bridge/
COPY packages/tokens/package.json packages/tokens/
# Behind a proxy that re-signs TLS? Pass its CA: docker build --secret id=ca,src=/path/ca.pem …
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @hivedev/tokens build && pnpm -r run build \
 && test -f apps/server/dist/index.js && test -f apps/web/dist/index.html && test -f apps/bridge/dist/hive-bridge.mjs
# The server with only what it needs to run.
RUN pnpm --filter @hivedev/server deploy --prod --legacy /out/apps/server \
 && rm -rf /out/apps/server/src /out/apps/server/test /out/apps/server/scripts \
 && mkdir -p /out/apps/web /out/apps/bridge \
 && cp -r apps/web/dist /out/apps/web/dist && cp -r apps/bridge/dist /out/apps/bridge/dist && cp -r terms /out/terms

FROM node:${NODE_VERSION}-bookworm-slim
ARG HIVE_COMMIT=""
LABEL org.opencontainers.image.title="Hive" \
      org.opencontainers.image.description="Every AI you pay for, working as one hive. Self-hosted." \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.opencontainers.image.source="https://github.com/gurudeep306/hivedev" \
      org.opencontainers.image.revision="${HIVE_COMMIT}"
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4100 \
    HIVE_DATA_DIR=/data \
    HIVE_WEB_DIR=/app/apps/web/dist \
    HIVE_BRIDGE_FILE=/app/apps/bridge/dist/hive-bridge.mjs \
    HIVE_TERMS_DIR=/app/terms \
    HIVE_TRUST_PROXY=1 \
    HIVE_COMMIT=${HIVE_COMMIT}
WORKDIR /app/apps/server
COPY --from=build --chown=node:node /out /app
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4100)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/index.js"]
