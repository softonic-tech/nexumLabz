# =============================================================================
# apps/dashboard — production image (Next 15 standalone).
#
# Build from the WORKSPACE ROOT:
#   docker build -f apps/dashboard/Dockerfile -t nexum-dashboard .
#
# NEXT_PUBLIC_* VARIABLES ARE BAKED IN AT BUILD TIME, not read at runtime. Next
# inlines them into the client bundle during `next build`, so they must be
# passed as --build-arg here; setting them only in the runtime environment
# leaves the browser with `undefined`.
#
# Server-only secrets (SESSION_SECRET, API_INTERNAL_URL) are the opposite: they
# are runtime environment only and must never become build args.
# =============================================================================

FROM node:20.19-alpine AS deps
WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/dashboard/package.json apps/dashboard/
COPY apps/dashboard/package.json apps/dashboard/
COPY libs/config/package.json libs/config/
COPY libs/contracts/package.json libs/contracts/
COPY libs/db/package.json libs/db/
COPY libs/email-templates/package.json libs/email-templates/
COPY libs/i18n/package.json libs/i18n/
COPY libs/money/package.json libs/money/
COPY libs/observability/package.json libs/observability/
COPY libs/testing/package.json libs/testing/
COPY libs/ui/package.json libs/ui/

RUN pnpm install --frozen-lockfile


FROM node:20.19-alpine AS build
WORKDIR /app
RUN corepack enable

ARG NEXT_PUBLIC_WP_URL
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_AFFILIATE_SIGNUP_URL
ARG WP_IMAGE_HOST
ENV NEXT_PUBLIC_WP_URL=$NEXT_PUBLIC_WP_URL \
    NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_AFFILIATE_SIGNUP_URL=$NEXT_PUBLIC_AFFILIATE_SIGNUP_URL \
    WP_IMAGE_HOST=$WP_IMAGE_HOST \
    NEXT_TELEMETRY_DISABLED=1

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# SESSION_SECRET is deliberately NOT a build arg. It is read at runtime only,
# and baking a secret into an image layer makes it readable by anyone who can
# pull the image — `docker history` is not a secret store.
RUN pnpm nx run storefront:build


FROM node:20.19-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3001 \
    HOSTNAME=0.0.0.0

RUN addgroup -S nexum && adduser -S -G nexum nexum

# The standalone output carries its own minimal node_modules, traced from the
# actual import graph — so no pnpm install happens in this stage and the image
# does not contain the workspace's dev dependencies.
COPY --from=build --chown=nexum:nexum /app/apps/dashboard/.next/standalone ./
COPY --from=build --chown=nexum:nexum /app/apps/dashboard/.next/static ./apps/dashboard/.next/static
COPY --from=build --chown=nexum:nexum /app/apps/dashboard/public ./apps/dashboard/public

USER nexum

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Path mirrors the workspace layout because outputFileTracingRoot is the
# workspace root — standalone preserves the app's position under it.
CMD ["node", "apps/dashboard/server.js"]
