import { fetchWithTimeout } from "@/lib/fetch-timeout";

/**
 * Album artwork from Deezer's public search API — the SECONDARY
 * catalog cover source, tried when Apple/iTunes Search has no match
 * (see lib/clients/album-art.ts).
 *
 * Deezer's catalog and search index differ from Apple's — it reliably
 * carries indie / smaller-label releases that iTunes Search either
 * hasn't indexed yet or doesn't stock. Confirmed against titles that
 * return nothing on iTunes Search but are plainly on streaming: The
 * Afghan Whigs' "Soft Control" (on the Apple *store* — but its iTunes
 * Search index lags — and on Deezer), Squirrel Flower's "Say a Prayer
 * to the Gods of Getting Going". Independent of Cover Art Archive.
 *
 * No auth. The `artist:"…" album:"…"` field query is precise — it
 * avoids the wrong-artist matches a bare album-title search produces.
 * Returns a 500px cover URL or null; fail-soft.
 */
export async function getDeezerAlbumArtwork(
  artist: string,
  album: string,
): Promise<string | null> {
  if (!artist.trim() || !album.trim()) return null;
  // Drop embedded quotes so they can't break out of the field query.
  const esc = (s: string) => s.replace(/"/g, " ");
  try {
    const params = new URLSearchParams({
      q: `artist:"${esc(artist)}" album:"${esc(album)}"`,
      limit: "1",
    });
    const res = await fetchWithTimeout(
      `https://api.deezer.com/search/album?${params.toString()}`,
      { next: { revalidate: 60 * 60 * 24 * 7 } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      data?: { cover_big?: string; cover_medium?: string }[];
    };
    const hit = data.data?.[0];
    return hit?.cover_big ?? hit?.cover_medium ?? null;
  } catch {
    return null;
  }
}

/**
 * Track cover artwork from Deezer's track search — the matched track's
 * album cover. Secondary catalog source for track-oriented covers when
 * iTunes Search misses. Keyless, fail-soft.
 */
export async function getDeezerTrackArtwork(
  artist: string,
  track: string,
): Promise<string | null> {
  if (!artist.trim() || !track.trim()) return null;
  const esc = (s: string) => s.replace(/"/g, " ");
  try {
    const params = new URLSearchParams({
      q: `artist:"${esc(artist)}" track:"${esc(track)}"`,
      limit: "1",
    });
    const res = await fetchWithTimeout(
      `https://api.deezer.com/search?${params.toString()}`,
      { next: { revalidate: 60 * 60 * 24 * 7 } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      data?: { album?: { cover_big?: string; cover_medium?: string } }[];
    };
    const album = data.data?.[0]?.album;
    return album?.cover_big ?? album?.cover_medium ?? null;
  } catch {
    return null;
  }
}

/**
 * Artist photo from Deezer's public search API (no key). Fallback when
 * neither Wikidata nor fanart.tv has a picture, which is common for
 * French and independent artists. Only an exact name match (ignoring case
 * and accents) is accepted, so a homonym search never puts the wrong face
 * on an artist. Deezer's own "no picture" placeholder (an empty image hash
 * in the URL) counts as a miss. Fail-soft.
 */
export async function getDeezerArtistPicture(
  name: string,
): Promise<string | null> {
  const wanted = normName(name);
  if (!wanted) return null;
  try {
    const params = new URLSearchParams({
      q: `artist:"${name.replace(/"/g, " ")}"`,
      limit: "5",
    });
    const res = await fetchWithTimeout(
      `https://api.deezer.com/search/artist?${params.toString()}`,
      {
        headers: { Accept: "application/json" },
        next: { revalidate: 60 * 60 * 24 },
      },
      6000,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      data?: { name?: string; picture_big?: string; picture_medium?: string }[];
    };
    const hit = data.data?.find((a) => a.name && normName(a.name) === wanted);
    const url = hit?.picture_big ?? hit?.picture_medium ?? null;
    if (!url || /\/artist\/\//.test(url)) return null;
    return url;
  } catch {
    return null;
  }
}

function normName(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
