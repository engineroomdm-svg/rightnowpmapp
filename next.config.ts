import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page is per-user and per-organization, so nothing is prerendered.
  cacheComponents: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
