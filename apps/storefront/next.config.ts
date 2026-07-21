import createNextIntlPlugin from "next-intl/plugin";
import path from "node:path";
import type { NextConfig } from "next";

// Prefer WP_IMAGE_HOST; otherwise derive the hostname from NEXT_PUBLIC_WP_URL
// (always set in any working deployment) so product images never silently 404
// on a "localhost" fallback.
const wpImageHost =
  process.env.WP_IMAGE_HOST ??
  (process.env.NEXT_PUBLIC_WP_URL
    ? new URL(process.env.NEXT_PUBLIC_WP_URL).hostname
    : "localhost");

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
  images: {
    remotePatterns: [{ protocol: "https", hostname: wpImageHost }],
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
