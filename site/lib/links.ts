export const GITHUB_URL = "https://github.com/alexisdechiara/monochord";
export const GUIDE_URL = `${GITHUB_URL}/blob/main/docs/self-hosting.md`;
export const LICENSE_URL = `${GITHUB_URL}/blob/main/LICENSE`;
/** The author's own instance, shown as the live example. */
export const DEMO_URL = "https://music.alexisdechiara.fr";
export const AUTHOR_URL = "https://alexisdechiara.fr";
export const ACHORDION_URL = "https://github.com/jherskowitz/achordion";
export const LISTENBRAINZ_URL = "https://listenbrainz.org";
export const MUSICBRAINZ_URL = "https://musicbrainz.org";
export const METABRAINZ_URL = "https://metabrainz.org";

/** Trimmed from docker-compose.example.yml at the root of the repository. */
export const COMPOSE_FILE = `services:
  monochord:
    image: ghcr.io/alexisdechiara/monochord:latest
    restart: unless-stopped
    environment:
      SITE_URL: https://music.example.com
    ports:
      - "127.0.0.1:3000:3000"
    volumes:
      - monochord-data:/data

volumes:
  monochord-data:`;

/** Public URL of this site, for canonical links and preview images. */
export function siteUrl(): string {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, "");
  // Set by Vercel at build time: the production domain, without scheme.
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3100";
}
