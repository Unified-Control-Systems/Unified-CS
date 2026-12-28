# syntax=docker/dockerfile:1

FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable pnpm

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages ./packages
RUN pnpm install --frozen-lockfile --ignore-scripts

FROM deps AS builder
COPY apps/api ./apps/api
RUN pnpm --filter api exec prisma generate --config prisma7.config.ts
RUN pnpm --filter api build

# Production dependencies only, at the versions in the lockfile. `pnpm deploy`
# is not used because pnpm 10 requires inject-workspace-packages for it.
FROM base AS prod-deps
RUN apk add --no-cache openssl
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/package.json
RUN pnpm install --filter api --prod --frozen-lockfile --ignore-scripts
# Install scripts are skipped, so download the engine that `prisma migrate
# deploy` needs. bcrypt ships prebuilt binaries and needs no script.
RUN node node_modules/.pnpm/node_modules/@prisma/engines/scripts/postinstall.js

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4000
ENV UPLOAD_DIR=/app/storage/uploads

# Needed by Prisma's migration engine.
RUN apk add --no-cache openssl

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nestjs && \
    mkdir -p /app/storage/uploads && \
    chown -R nestjs:nodejs /app

# apps/api/node_modules links into /app/node_modules, so keep the repo layout.
COPY --from=prod-deps --chown=nestjs:nodejs /app/node_modules ./node_modules
COPY --from=prod-deps --chown=nestjs:nodejs /app/apps/api ./apps/api
COPY --from=builder --chown=nestjs:nodejs /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder --chown=nestjs:nodejs /app/apps/api/prisma7.config.ts ./apps/api/prisma7.config.ts
COPY --from=builder --chown=nestjs:nodejs /app/apps/api/dist ./apps/api/dist

# `npx prisma migrate deploy --config prisma7.config.ts` also runs from here.
WORKDIR /app/apps/api
USER nestjs
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/main.js"]
