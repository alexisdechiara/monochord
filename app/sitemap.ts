import type { MetadataRoute } from "next";

/**
 * Sitemap: only the owner's profile pages. Catalog routes
 * (`/artist/*`, `/release-group/*`, `/recording/*`) are left out: the
 * set is unbounded, `app/robots.ts` keeps crawlers off them, and
 * MusicBrainz is the canonical source for that data.
 */

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const pages: Array<{
    path: string;
    changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
    priority: number;
  }> = [
    { path: "/", changeFrequency: "daily", priority: 1.0 },
    { path: "/listens", changeFrequency: "daily", priority: 0.8 },
    { path: "/stats", changeFrequency: "daily", priority: 0.8 },
    { path: "/loves", changeFrequency: "weekly", priority: 0.7 },
  ];

  return pages.map(({ path, changeFrequency, priority }) => ({
    url: `${SITE_URL}${path}`,
    lastModified: now,
    changeFrequency,
    priority,
  }));
}
