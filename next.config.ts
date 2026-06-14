import createNextIntlPlugin from "next-intl/plugin";
import path from "node:path";
import type { NextConfig } from "next";

const wpImageHost = process.env.WP_IMAGE_HOST ?? "localhost";

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname),
  images: {
    remotePatterns: [{ protocol: "https", hostname: wpImageHost }],
  },
};

const withNextIntl = createNextIntlPlugin();
export default withNextIntl(nextConfig);
