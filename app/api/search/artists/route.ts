import { getListenHistory } from "@/lib/listen-history";
import { musicBrainzQueueDepth, searchArtists, withLookupDeadline } from "@/lib/clients/musicbrainz";
import { mayQueryCatalog } from "@/lib/search-budget";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  escapeLucene,
  matchOwnerArtists,
  matchOwnerEntries,
  ownerAlbums,
  ownerArtists,
  ownerTracks,
  parseSearchQuery,
  type OwnerArtistHit,
  type OwnerEntryHit,
} from "@/lib/artist-search";
import type { StoredListen } from "@/lib/listen-history-core";

export const dynamic = "force-dynamic";

// The owner's artist list is rebuilt only when the history changes.
let artistsFor: StoredListen[] | null = null;
let artistsCache: OwnerArtistHit[] = [];
let albumsCache: OwnerEntryHit[] = [];
let tracksCache: OwnerEntryHit[] = [];

/**
 * Header artist search: `GET /api/search/artists?q=…`.
 *
 * Returns `{ mine, albums, tracks, catalog, catalogError }`: the owner's
 * own artists, albums and tracks matching the query (from the cached
 * history, instant, with play counts), then MusicBrainz's artist search (deadline-bound; on
 * failure `catalog` is empty and `catalogError` true, `mine` still
 * answers). Rate-limited per IP; the MusicBrainz half also has an
 * instance-wide budget (`lib/search-budget.ts`) and answers
 * `catalogBusy: true` past it. Never cached by shared caches.
 */
export async function GET(request: Request) {
  const limit = await checkRateLimit("search", request);
  if (!limit.ok) return Response.json({ error: "rateLimited" }, { status: 429 });

  const q = parseSearchQuery(new URL(request.url).searchParams.get("q"));
  if (!q) return Response.json({ error: "badQuery" }, { status: 400 });

  const { listens } = await getListenHistory().catch(() => ({ listens: [] as StoredListen[] }));
  if (artistsFor !== listens) {
    artistsCache = ownerArtists(listens);
    albumsCache = ownerAlbums(listens);
    tracksCache = ownerTracks(listens);
    artistsFor = listens;
  }
  const mine = matchOwnerArtists(artistsCache, q, 5);
  const albums = matchOwnerEntries(albumsCache, q, 3);
  const tracks = matchOwnerEntries(tracksCache, q, 3);

  // The catalog half has its own, stricter budgets (per visitor and for
  // the whole instance): it shares the MusicBrainz queue with every
  // artist and album page. Past them, only the owner's artists answer.
  const perVisitor = await checkRateLimit("catalog", request);
  if (!perVisitor.ok || !mayQueryCatalog(musicBrainzQueueDepth())) {
    return Response.json(
      { mine, albums, tracks, catalog: [], catalogError: true, catalogBusy: true },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }

  let catalogError = false;
  const found = await withLookupDeadline(searchArtists(escapeLucene(q), 8), 5000).catch((err: unknown) => {
    console.warn("[search] MusicBrainz:", err instanceof Error ? err.message : err);
    catalogError = true;
    return [];
  });
  const mineIds = new Set(mine.map((a) => a.mbid).filter(Boolean));
  const catalog = found
    .filter((a) => !mineIds.has(a.id))
    .slice(0, 6)
    .map((a) => ({
      mbid: a.id,
      name: a.name,
      disambiguation: a.disambiguation || null,
      type: a.type ?? null,
      country: a.country ?? null,
    }));

  return Response.json(
    { mine, albums, tracks, catalog, catalogError },
    { headers: { "Cache-Control": "private, max-age=60" } },
  );
}
