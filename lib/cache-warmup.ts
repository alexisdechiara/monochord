import "server-only";

import { inBackground } from "@/lib/background-work";
import { resolveArtistImage } from "@/lib/artist-image";
import { artistsToWarm } from "@/lib/cache-warmup-core";
import { loadArtistColors, refreshArtistColors } from "@/lib/artist-color-server";
import { getListenHistory } from "@/lib/listen-history";
import { refreshRecentReleases } from "@/lib/recent-releases";
import { refreshArtistGraph } from "@/lib/artist-graph";
import { getConcertSettings, refreshConcerts } from "@/lib/concerts-server";

/**
 * Resolves the photos of the owner's most played artists in the
 * background, so the overview and the stats show them without waiting
 * for MusicBrainz's one-request-per-second queue. Every call it makes to
 * MusicBrainz or ListenBrainz goes in the background lane, behind the
 * visitors' ones.
 * Already cached photos cost a disk read and no request. Then computes
 * the artists' own colours (lib/artist-color-server.ts), then, once a
 * day, their recent releases (lib/recent-releases.ts), then the
 * Relations page's graph (lib/artist-graph.ts).
 */
/** How many artists get a colour of their own. */
const COLOUR_ARTISTS = 150;
const FIRST_RUN_DELAY_MS = 60_000;
const EVERY_MS = 6 * 60 * 60_000;

const KEY = Symbol.for("monochord.cache-warmup");
const g = globalThis as unknown as { [KEY]?: { timer: ReturnType<typeof setInterval> | null; running: boolean } };
const rt = (g[KEY] ??= { timer: null, running: false });

export async function warmCaches(): Promise<void> {
  if (rt.running) return;
  rt.running = true;
  try {
    const { listens } = await getListenHistory();
    const artists = artistsToWarm(listens, Math.floor(Date.now() / 1000));
    let found = 0;
    for (const a of artists) {
      const { url } = await inBackground(() => resolveArtistImage(a.mbid, undefined, undefined, a.name)).catch(
        () => ({ url: null }),
      );
      if (url) found++;
    }
    if (artists.length) console.info(`[warmup] artist photos: ${found}/${artists.length}`);
    const coloured = await inBackground(() =>
      refreshArtistColors(artistsToWarm(listens, Math.floor(Date.now() / 1000), COLOUR_ARTISTS), listens),
    );
    if (coloured) console.info(`[warmup] artist colours computed: ${coloured}`);
    const releases = await refreshRecentReleases(listens);
    if (releases !== null) console.info(`[warmup] recent releases: ${releases}`);
    if (getConcertSettings()) await refreshConcerts();
    // Last: the first collection takes about a second per artist. Its
    // ListenBrainz calls also go behind the visitors' ones.
    await inBackground(() => refreshArtistGraph());
  } catch (err) {
    console.warn("[warmup] stopped:", err instanceof Error ? err.message : err);
  } finally {
    rt.running = false;
  }
}

/** From `instrumentation.ts`. Idempotent. */
export function startCacheWarmup(): void {
  void loadArtistColors().catch(() => {});
  if (rt.timer || process.env.CACHE_WARMUP === "off") return;
  setTimeout(() => void warmCaches(), FIRST_RUN_DELAY_MS).unref?.();
  rt.timer = setInterval(() => void warmCaches(), EVERY_MS);
  rt.timer.unref?.();
}
