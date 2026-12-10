import type { NextConfig } from "next";

const apiUrl = process.env.API_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  output: "standalone",
  // Compression would buffer the server-sent event stream of answers.
  compress: false,
  async rewrites() {
    // The browser only ever talks to this origin; /api is proxied to the Express server,
    // so the session cookie is first-party and there is no CORS surface.
    return [{ source: "/api/:path*", destination: `${apiUrl}/api/:path*` }];
  },
};

export default nextConfig;
