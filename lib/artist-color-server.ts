import "server-only";

import { cachedArtistImageByMbid } from "@/lib/artist-image";
import { artistColorRows, setArtistColorTable } from "@/lib/artist-color";
import {
  fillForSource,
  isStale,
  sourceColorFromRgba,
  topCoverForArtist,
  type StoredArtistColor,
} from "@/lib/artist-palette";
import type { WarmArtist } from "@/lib/cache-warmup-core";
import { fetchImageSource } from "@/lib/image-fetch";
import { smallRgba } from "@/lib/image-pixels";
import { createJsonKv } from "@/lib/json-kv";
import type { StoredListen } from "@/lib/listen-history-core";

/**
 * Each artist's own colour, computed in the background from the cover
 * of the owner's most played album by them (then their photo) and kept
 * in the `kv` store `artist-colors`. Until an artist has one, the hashed
 * palette colour of `lib/artist-color.ts` stands in.
 */
const store = createJsonKv("artist-colors.json");
const TABLE = "v1:table";
/** Pause between two pictures, to stay gentle with Cover Art Archive. */
const PAUSE_MS = 400;

type Stored = Record<string, StoredArtistColor>;

let loaded: Stored | null = null;

async function readTable(): Promise<Stored> {
  if (loaded) return loaded;
  try {
    const raw = await store.get(TABLE);
    loaded = raw ? (JSON.parse(raw) as Stored) : {};
  } catch {
    loaded = {};
  }
  return loaded;
}

function publish(t: Stored): void {
  setArtistColorTable(
    Object.entries(t)
      .filter(([, c]) => c.bg && c.ink)
      .map(([mbid, c]) => [mbid, c.bg!, c.ink!] as const),
  );
}

/** Loads the stored colours into the shared table. From instrumentation. */
export async function loadArtistColors(): Promise<void> {
  publish(await readTable());
}

/** The colours to ship to the browser ([mbid, bg, ink] rows). */
export function artistColorsForClient(): [string, string, string][] {
  return artistColorRows();
}

async function colourOf(url: string): Promise<number | null> {
  const pixels = await smallRgba(await fetchImageSource(url));
  return sourceColorFromRgba(pixels);
}

async function compute(artist: WarmArtist, listens: StoredListen[]): Promise<StoredArtistColor> {
  const at = Date.now();
  let failed = false;
  const cover = topCoverForArtist(listens, artist.mbid);
  const photo = await cachedArtistImageByMbid(artist.mbid).catch(() => undefined);
  for (const [src, url] of [["cover", cover], ["photo", photo]] as const) {
    if (!url) continue;
    try {
      const argb = await colourOf(url);
      if (argb !== null) return { ...fillForSource(argb), src, at };
    } catch {
      failed = true;
    }
  }
  // Greyscale pictures keep the palette colour for a month; a failed
  // fetch or a missing picture is retried sooner.
  return { bg: null, ink: null, src: failed || (!cover && !photo) ? null : "cover", at };
}

/**
 * Computes the colours of `artists` that have none yet or an old one,
 * one picture at a time. Saves and publishes after each artist so a
 * restart loses nothing.
 */
export async function refreshArtistColors(artists: WarmArtist[], listens: StoredListen[]): Promise<number> {
  const t = await readTable();
  let done = 0;
  for (const a of artists) {
    const key = a.mbid.toLowerCase();
    if (!isStale(t[key], Date.now())) continue;
    t[key] = await compute(a, listens);
    done++;
    publish(t);
    await store.set(TABLE, JSON.stringify(t)).catch(() => {});
    await new Promise((r) => setTimeout(r, PAUSE_MS));
  }
  // Forget artists who left the list once their colour is old, so the
  // table (shipped to every page) stays the size of the list.
  const keep = new Set(artists.map((a) => a.mbid.toLowerCase()));
  let pruned = false;
  for (const key of Object.keys(t)) {
    if (!keep.has(key) && isStale(t[key], Date.now())) {
      delete t[key];
      pruned = true;
    }
  }
  if (pruned) {
    publish(t);
    await store.set(TABLE, JSON.stringify(t)).catch(() => {});
  }
  return done;
}
