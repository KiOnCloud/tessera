FROM node:24.15.0-bookworm-slim AS build
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install --global "$(node --print "require('./package.json').packageManager")"
COPY apps/web/package.json apps/web/
COPY apps/status/package.json apps/status/
COPY packages/core/package.json packages/core/
COPY packages/cli/package.json packages/cli/
COPY packages/react/package.json packages/react/
RUN pnpm install --frozen-lockfile --filter "@tessera/web..."
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/react packages/react
COPY apps/web apps/web
COPY docs docs
RUN pnpm --filter @tessera/web run build:node

FROM node:24.15.0-bookworm-slim
LABEL org.opencontainers.image.title="Tessera" \
      org.opencontainers.image.description="A lightweight translation management system for software products. Noncommercial use only." \
      org.opencontainers.image.source="https://github.com/KiOnCloud/tessera" \
      org.opencontainers.image.licenses="PolyForm-Noncommercial-1.0.0"
ENV NODE_ENV=production \
    PORT=3000 \
    DATABASE_URL=file:/data/tessera.db \
    STORAGE_DIR=/data/files
WORKDIR /app
COPY LICENSE docs/third-party-notices.md ./
COPY --from=build /repo/apps/web/.output ./.output
COPY --from=build /repo/apps/web/drizzle ./drizzle
COPY --from=build /repo/apps/web/scripts/backup-sqlite.ts ./scripts/
COPY --from=build /repo/apps/web/src/server/platform/sqlite-backup.ts ./src/server/platform/
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then((answer) => process.exit(answer.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", ".output/server/index.mjs"]
