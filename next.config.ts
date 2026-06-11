import type { NextConfig } from "next";

const wpImageHost = process.env.WP_IMAGE_HOST ?? "localhost";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: wpImageHost },
      { protocol: "http", hostname: wpImageHost },
    ],
  },
};

export default nextConfig;
