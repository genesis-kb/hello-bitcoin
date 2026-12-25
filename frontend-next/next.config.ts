import type { NextConfig } from "next";

// FastAPI serves the API on port 8001, and serves this app's build (out/) at / (backend/frontend.py).
const API_ORIGIN = process.env.API_ORIGIN ?? "http://localhost:8001";
const isDev = process.env.NODE_ENV === "development";

const nextConfig: NextConfig = {
  // Build to plain static files in out/, which FastAPI (or a CDN) can serve without a Node server.
  // Static export doesn't support cacheComponents, partialPrefetching or rewrites, so those stay off.
  output: isDev ? undefined : "export",
  // Emit login/index.html rather than login.html, so FastAPI's StaticFiles serves /login/.
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // In dev only: forward /api to FastAPI, so the browser sees one origin (no CORS changes needed).
  // skipTrailingSlashRedirect stops trailingSlash from turning /api/books into /api/books/ before
  // the rewrite; FastAPI's routes have no trailing slash.
  ...(isDev && {
    skipTrailingSlashRedirect: true,
    async rewrites() {
      return [{ source: "/api/:path*", destination: `${API_ORIGIN}/api/:path*` }];
    },
  }),
};

export default nextConfig;
