FROM node:24.23.0-bookworm-slim AS system
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 \
    PLAYWRIGHT_BROWSERS_PATH=/opt/playwright \
    PLAYWRIGHT_CHANNEL=chromium PDF_BROWSER_CHANNEL=chromium \
    DEPLOYMENT_TARGET=railway-demo STORAGE_DRIVER=local \
    STORAGE_ROOT=/data/private REPLAY_EXTRACTION_DIR=/data/replay/extraction \
    REPLAY_CAM_DIR=/data/replay/cam CLAMSCAN_PATH=/app/deploy/clamscan.sh \
    WORKER_HEARTBEAT_PATH=/tmp/creditos-worker-heartbeat.json
WORKDIR /app
# ca-certificates also installs OpenSSL. Build and runtime use the same ABI so
# Prisma bundles the correct native migration engine before deployment.
RUN apt-get update && apt-get install -y --no-install-recommends gosu tini clamav clamav-freshclam ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global pnpm@11.25.0

FROM system AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=creditos-pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod=false --store-dir=/pnpm/store --network-concurrency=8 --fetch-timeout=300000
COPY . .
RUN pnpm db:generate && pnpm build

FROM system AS browser
COPY --from=build /app/node_modules ./node_modules
# Cache the browser/system dependencies independently of application source edits.
RUN node node_modules/playwright/cli.js install --with-deps chromium \
    && chmod -R a+rX /opt/playwright

FROM browser AS runtime
COPY --from=build /app/.next ./.next
COPY --from=build /app/src ./src
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/deploy ./deploy
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/fixtures ./fixtures
COPY --from=build /app/tests/helpers ./tests/helpers
COPY --from=build /app/package.json /app/pnpm-lock.yaml /app/pnpm-workspace.yaml /app/prisma.config.ts /app/tsconfig.json /app/next.config.mjs ./
RUN chmod +x deploy/*.sh
EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini", "-g", "--", "/app/deploy/entrypoint.sh"]
