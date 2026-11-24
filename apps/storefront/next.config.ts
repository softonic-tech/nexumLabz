import createNextIntlPlugin from "next-intl/plugin";
import path from "node:path";
import type { NextConfig } from "next";

/**
 * Where `next/image` is allowed to load product media from.
 *
 * Product imagery comes from our own object store. The API builds a media URL as
 * `${S3_ENDPOINT}/${S3_BUCKET}/${key}`
 * (`apps/api/src/modules/media/media.service.ts`), which in development is MinIO
 * on `http://localhost:9002` and in production is a CDN in front of the same
 * bucket.
 *
 * DO NOT hardcode `protocol: "https"` here. An http dev origin cannot match an
 * https-only pattern, and next/image's failure mode is a 400 from the optimiser
 * rather than a broken-image icon — so the mismatch reads as a server bug.
 *
 * COMMA-SEPARATED, because a real deployment has at least two: the CDN that
 * serves customers and the bucket origin that serves a preview environment.
 * PROTOCOL FROM THE URL, so `http://localhost:9002` in dev and `https://…` in
 * production are both expressed rather than one being assumed.
 *
 * An unparseable entry is DROPPED rather than crashing the build: this runs at
 * build time in CI, and a stray trailing comma in an env var should not fail a
 * deploy of everything else.
 */
function mediaRemotePatterns(): { protocol: "http" | "https"; hostname: string; port?: string }[] {
  const configured = process.env.NEXT_PUBLIC_MEDIA_URL ?? "http://localhost:9002";

  return configured
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .flatMap((entry) => {
      try {
        const url = new URL(entry);
        const protocol = url.protocol === "http:" ? "http" : "https";

        // ON LOOPBACK THE PORT IS DELIBERATELY NOT PINNED. The same bucket is
        // reachable on different ports depending on how the stack is running —
        // MinIO publishes 9002 on the host and 9000 inside the compose network,
        // and a tunnel or a proxy in front of it adds another — so pinning one
        // makes next/image answer 400 for the rest. `localhost` is not routable
        // from anywhere else, so widening it costs nothing.
        //
        // It is NOT a licence for media to live on an app's own port. Media
        // comes from the object store, full stop: `pnpm db:seed` uploads its
        // fixtures there rather than pointing at the storefront's `public/`
        // directory, which used to make images load only when the storefront
        // itself happened to be on 3100 — and fail as a silent ECONNREFUSED,
        // never a 400, precisely because this pattern still matched.
        //
        // Next's matcher (`matchRemotePattern`) skips the port check only when
        // `port` is UNDEFINED; `port: ""` means "the default port", which is the
        // opposite. Hence the omission rather than an empty string — and hence
        // the explicit `port: url.port` on the non-loopback branch, so a real
        // CDN origin is pinned exactly rather than matching any port by accident.
        const isLoopback = url.hostname === "localhost" || url.hostname === "127.0.0.1";

        return [
          {
            protocol,
            hostname: url.hostname,
            ...(isLoopback ? {} : { port: url.port }),
          } as const,
        ];
      } catch {
        return [];
      }
    });
}

// Standalone output makes Next copy/symlink the traced node_modules into
// `.next/standalone`. On Windows that copy uses symlinks, which fail with
// `EPERM: operation not permitted, symlink` unless Developer Mode or an elevated
// shell is active — the compile, type-check and static generation all succeed
// and only the trace-copy step throws. The Docker image is built on Linux, where
// this never happens, so gate standalone on the platform: Linux/CI keep the
// self-contained bundle the Dockerfile needs, and a local Windows `next build`
// completes instead of dying at the very last step. Force it back on anywhere
// with NEXT_FORCE_STANDALONE=1.
const useStandalone =
  process.platform !== "win32" || process.env.NEXT_FORCE_STANDALONE === "1";

const nextConfig: NextConfig = {
  // Emits a self-contained server bundle with only the traced dependencies, so
  // the runtime image does not need node_modules at all. Required by the
  // Dockerfile in this directory; without it the image would have to carry the
  // entire pnpm store.
  ...(useStandalone ? { output: "standalone" as const } : {}),
  // Must point at the pnpm workspace root, not the app dir: standalone output
  // tracing otherwise misses deps hoisted into the root node_modules/.pnpm store.
  outputFileTracingRoot: path.join(__dirname, "../.."),
  // Allow public tunnel hosts to reach the dev server without cross-origin blocks.
  allowedDevOrigins: [
    "*.ngrok-free.app",
    "*.ngrok.app",
    "*.trycloudflare.com",
    "*.loca.lt",
  ],
  async redirects() {
    return [{ source: "/lab-tests", destination: "/coa", permanent: true }];
  },
  images: {
    remotePatterns: mediaRemotePatterns(),
  },
  // Baseline security headers on every response. A full nonce-based CSP is a
  // followUp: Next injects inline hydration scripts, so a strict CSP needs
  // per-request nonce middleware and would otherwise break rendering of the live
  // storefront (which this migration pass must not disturb).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
          },
        ],
      },
    ];
  },
};

const withNextIntl = createNextIntlPlugin();
export default withNextIntl(nextConfig);
