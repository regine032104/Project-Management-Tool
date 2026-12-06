import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@cohivra/shared", "@cohivra/editor"],
  poweredByHeader: false,
  // A second copy of the app can run beside the first when it is given its own folder, for example NEXT_DIST_DIR=.next-online.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
  async headers() {
    return [{
      source: "/(.*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
      ],
    }];
  },
};

export default nextConfig;
