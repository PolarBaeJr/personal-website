import type { NextConfig } from "next";

// Everything here stays inline: the run image copies only this file, so it
// can't import from src/.

const isDev = process.env.NODE_ENV === "development";

// Next's inline flight scripts and the inline theme script rule out a nonce
// or hash policy with prerendered shells, so script-src keeps
// 'unsafe-inline'. form-action lists where the OAuth consent form may
// redirect: the Claude callbacks and loopback clients. Cloudflare injects
// its Web Analytics beacon at the edge: the script loads from
// static.cloudflareinsights.com and reports to cloudflareinsights.com.
const documentCsp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  `connect-src 'self' https://cloudflareinsights.com${isDev ? " ws://localhost:* ws://127.0.0.1:*" : ""}`,
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://claude.ai https://claude.com http://localhost:* http://127.0.0.1:*",
  "frame-ancestors 'none'",
].join("; ");

const apiCsp = "default-src 'none'; frame-ancestors 'none'";

const noIndex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // A header set here replaces the same header set by a route handler, and
  // a later entry replaces an earlier one for the same key.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
      // Not /media/: its handler sends a stricter policy of its own.
      {
        source: "/((?!media/).*)",
        headers: [{ key: "Content-Security-Policy", value: documentCsp }],
      },
      {
        source: "/api/:path*",
        headers: [{ key: "Content-Security-Policy", value: apiCsp }],
      },
      {
        source: "/mcp",
        headers: [{ key: "Content-Security-Policy", value: apiCsp }],
      },
      { source: "/admin/:path*", headers: noIndex },
      { source: "/login", headers: noIndex },
      { source: "/oauth/:path*", headers: noIndex },
      { source: "/upload/:path*", headers: noIndex },
      { source: "/api/:path*", headers: noIndex },
      { source: "/mcp", headers: noIndex },
    ];
  },
};

export default nextConfig;
