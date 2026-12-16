import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Font tiếng Việt cho xuất PDF được đọc từ đĩa lúc chạy.
  outputFileTracingIncludes: { "/du-an/**": ["./src/assets/fonts/**"] },
  serverExternalPackages: ["@react-pdf/renderer"],
  partialPrefetching: true,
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
