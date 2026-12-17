import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { getAllPosts, getContentStamps, getProjects } from "@/lib/content";
import { RESUME_TYPES } from "@/lib/resume-types";
import { siteOrigin } from "@/lib/site-url";

// Built per request from the cached content getters, so a post or project
// shows up (or drops out) as soon as it is saved. Public pages only: no
// drafts, no owner or API routes, no PDFs.

// Stamps share one fixed-width format, so string order is time order.
function latest(...stamps: Array<string | undefined>): string | undefined {
  return stamps.filter((stamp) => stamp !== undefined).sort().at(-1);
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const [projects, posts, stamps] = await Promise.all([
    getProjects(),
    getAllPosts(),
    getContentStamps(),
  ]);
  const origin = siteOrigin();
  const entry = (path: string, lastModified?: string) =>
    lastModified ? { url: origin + path, lastModified } : { url: origin + path };

  return [
    entry("/", latest(stamps.site, stamps.home, stamps.projects)),
    entry("/about", stamps.about),
    entry("/projects", stamps.projects),
    ...projects.map((project) => entry(`/projects/${project.slug}`, stamps.projects)),
    entry("/blog", latest(...posts.map((post) => stamps[`post:${post.slug}`]))),
    ...posts.map((post) =>
      entry(`/blog/${post.slug}`, stamps[`post:${post.slug}`] ?? post.date),
    ),
    entry("/resume"),
    ...RESUME_TYPES.map((type) => entry(`/resume/${type}`)),
    entry("/contact"),
    entry("/playground"),
    entry("/playground/journal-entries"),
    entry("/socials", latest(stamps.socials, stamps.site)),
  ];
}
