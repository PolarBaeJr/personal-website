import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site-url";

// Prerendered, so the origin is the one known at build. /media and /_next
// stay crawlable so pages render for crawlers.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/login", "/oauth", "/upload", "/api", "/mcp"],
    },
    sitemap: siteOrigin() + "/sitemap.xml",
  };
}
