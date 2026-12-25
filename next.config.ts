import type { NextConfig } from "next";

const ocrApi = process.env.NEXT_PUBLIC_OCR_API_URL ?? "http://localhost:4444";

const nextConfig: NextConfig = {
  // The OCR service does not allow calls from web pages (no CORS), so the web server passes photos on.
  rewrites: async () => [{ source: "/ocr-api/:path*", destination: `${ocrApi}/:path*` }],
  // Reading a photo can take longer than the default 30 seconds.
  experimental: { proxyTimeout: 120_000 },
  // Builds a self-contained server in .next/standalone for the Docker image.
  output: "standalone",
  cacheComponents: true,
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
