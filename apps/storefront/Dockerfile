# =============================================================================
# apps/storefront — production image (Next 15 standalone).
#
# Build from the WORKSPACE ROOT:
#   docker build -f apps/storefront/Dockerfile -t nexum-storefront .
#
# NEXT_PUBLIC_* VARIABLES ARE BAKED IN AT BUILD TIME, not read at runtime. Next
# inlines them into the client bundle during `next build`, so they must be
# passed as --build-arg here; setting them only in the runtime environment
# leaves the browser with `undefined`. That is why they appear as ARGs below and
# not merely in the deploy manifest.
# =============================================================================

FROM node:20.19-alpine AS deps
WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/storefront/package.json apps/storefront/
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

# Reuse the pnpm that the deps stage already downloaded.
#
# `corepack enable` only shims the binaries; the pnpm tarball itself is fetched
# on FIRST USE, and each build stage starts with an empty corepack cache. So a
# plain `corepack enable` here re-downloads pnpm from registry.npmjs.org — one
# extra network round trip per stage, and the point where this build actually
# failed (ETIMEDOUT on IPv4, ENETUNREACH on IPv6) even though the deps stage had
# just installed 1700 packages successfully. Copying the cache makes the later
# stages need no network at all.
COPY --from=deps /root/.cache/node/corepack /root/.cache/node/corepack

# NEXT_PUBLIC_* only. Next INLINES these into the client bundle at build time, so
# they are baked into the image and cannot be changed by a runtime
# `environment:`. Everything server-side — REVALIDATE_SIGNING_SECRET,
# API_INTERNAL_URL, TURNSTILE_SECRET_KEY — is read at runtime and must NOT appear
# here: a value in a build arg is readable from `docker history`.
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_MEDIA_URL
ARG NEXT_PUBLIC_ACCOUNT_URL
# The Turnstile SITE key — public by design (it ships in the bundle and sits in
# the DOM as `data-sitekey`), unlike TURNSTILE_SECRET_KEY above, which must stay
# a runtime value. It was missing here while Dokploy's build args carried it, so
# the build silently dropped it: the widget still rendered, because the page is
# server-rendered and picks the value out of the RUNTIME env, but the client
# bundle was compiled with it empty — so `readTurnstileToken` returned the
# "not configured" placeholder and every sign-up would have been rejected by an
# API that was verifying for real. The HTML looked correct throughout.
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY
# The GA4 measurement id (G-XXXX). Public, and inlined like the rest: unset at
# BUILD time means no analytics and no cookie banner, whatever the runtime env says.
ARG NEXT_PUBLIC_GA_MEASUREMENT_ID
# The client's Tag Manager container (GTM-XXXX). Public, inlined; unset at
# BUILD time means no container.
ARG NEXT_PUBLIC_GTM_ID
# The TikTok pixel id — public, inlined. Unset at BUILD time means no pixel.
ARG NEXT_PUBLIC_TIKTOK_PIXEL_ID
# The Umami website id — public, inlined like the rest. Unset at BUILD time
# means Umami is simply absent. (The Meta pixel arg was removed with the pixel.)
ARG NEXT_PUBLIC_UMAMI_WEBSITE_ID
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_MEDIA_URL=$NEXT_PUBLIC_MEDIA_URL \
    NEXT_PUBLIC_ACCOUNT_URL=$NEXT_PUBLIC_ACCOUNT_URL \
    NEXT_PUBLIC_TURNSTILE_SITE_KEY=$NEXT_PUBLIC_TURNSTILE_SITE_KEY \
    NEXT_PUBLIC_GA_MEASUREMENT_ID=$NEXT_PUBLIC_GA_MEASUREMENT_ID \
    NEXT_PUBLIC_GTM_ID=$NEXT_PUBLIC_GTM_ID \
    NEXT_PUBLIC_TIKTOK_PIXEL_ID=$NEXT_PUBLIC_TIKTOK_PIXEL_ID \
    NEXT_PUBLIC_UMAMI_WEBSITE_ID=$NEXT_PUBLIC_UMAMI_WEBSITE_ID \
    NEXT_TELEMETRY_DISABLED=1

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# `next build` performs the ISR fetches for statically-generated pages —
# `generateStaticParams` pages the whole catalog and `sitemap.ts` reads it again —
# so the API must resolve from inside the build container. A build that cannot
# reach it pre-renders no product pages and emits a sitemap with no products,
# rather than failing; which is why this is called out here rather than left to
# be discovered in production.
RUN pnpm nx run storefront:build


FROM node:20.19-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup -S nexum && adduser -S -G nexum nexum

# The standalone output carries its own minimal node_modules, traced from the
# actual import graph — so no pnpm install happens in this stage and the image
# does not contain the workspace's dev dependencies.
COPY --from=build --chown=nexum:nexum /app/apps/storefront/.next/standalone ./
COPY --from=build --chown=nexum:nexum /app/apps/storefront/.next/static ./apps/storefront/.next/static
COPY --from=build --chown=nexum:nexum /app/apps/storefront/public ./apps/storefront/public

USER nexum

EXPOSE 3000

# /api/health, NOT /: with maintenance mode on, / is a deliberate 503, and a
# probe on it had the orchestrator kill the container in a loop (2026-11-03).
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Path mirrors the workspace layout because outputFileTracingRoot is the
# workspace root — standalone preserves the app's position under it.
CMD ["node", "apps/storefront/server.js"]
