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

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname),
  images: {
    remotePatterns: [{ protocol: "https", hostname: wpImageHost }],
  },
};

const withNextIntl = createNextIntlPlugin();
export default withNextIntl(nextConfig);
