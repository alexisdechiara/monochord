import "server-only";

import { inBackground } from "@/lib/background-work";
import { getArtist } from "@/lib/clients/musicbrainz";
import { normalizeArtistRelations } from "@/lib/artist-relations";
import { getSimilarArtists } from "@/lib/clients/listenbrainz";
import { createJsonKv } from "@/lib/json-kv";
import { getListenHistory } from "@/lib/listen-history";
import {
  buildArtistGraph,
  featPairs,
  graphArtists,
  type ArtistGraph,
  type ArtistSource,
} from "@/lib/artist-graph-core";

/**
 * The Relations page's graph. A background job (run after the cache
 * warm-up, `lib/cache-warmup.ts`) fetches, for each artist of the owner's
 * history, its MusicBrainz genres, tags and artist relations (in the
 * queue's background lane) and its ListenBrainz similar artists, keeps
 * them in the `kv` store `artist-graph-sources` (30 days), then builds the
 * graph (`lib/artist-graph-core.ts`) and stores it in `artist-graph`.
 * The graph is rebuilt every 100 new artists, so the page fills in while
 * the first collection runs (about a second per artist).
 */

/** Artists in the graph at most, most played first. */
const MAX_ARTISTS = 1500;
/** Listens an artist needs to be in the graph. */
const MIN_LISTENS = 3;
const SOURCE_TTL_S = 30 * 86_400;
const REBUILD_EVERY = 100;
const SIMILAR_LIMIT = 25;
/** Stop a run after this many MusicBrainz failures in a row (it's down). */
const MAX_FAILURES_IN_A_ROW = 5;

const sources = createJsonKv("artist-graph-sources.json");
const stored = createJsonKv("artist-graph.json");
const GRAPH_KEY = "graph";

export type ArtistGraphStatus = "empty" | "building" | "ready";

const KEY = Symbol.for("monochord.artist-graph");
const g = globalThis as unknown as {
  [KEY]?: { running: boolean; done: number; total: number; graph: ArtistGraph | null; loaded: boolean };
};
const rt = (g[KEY] ??= { running: false, done: 0, total: 0, graph: null, loaded: false });

function parseSource(raw: string | null): ArtistSource | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as ArtistSource;
    return Array.isArray(s.genres) && Array.isArray(s.tags) && Array.isArray(s.rels) && Array.isArray(s.similar)
      ? s
      : null;
  } catch {
    return null;
  }
}

async function loadGraph(): Promise<ArtistGraph | null> {
  if (rt.loaded) return rt.graph;
  try {
    const raw = await stored.get(GRAPH_KEY);
    const parsed = raw ? (JSON.parse(raw) as ArtistGraph) : null;
    rt.graph = parsed?.v === 1 && Array.isArray(parsed.nodes) ? parsed : null;
  } catch {
    rt.graph = null;
  }
  rt.loaded = true;
  return rt.graph;
}

/** What the page shows: the stored graph and where the collection is. */
export async function getArtistGraph(): Promise<{
  graph: ArtistGraph | null;
  status: ArtistGraphStatus;
  progress: { done: number; total: number } | null;
}> {
  const graph = await loadGraph().catch(() => null);
  const status: ArtistGraphStatus = rt.running ? "building" : graph && graph.nodes.length ? "ready" : "empty";
  return { graph, status, progress: rt.running ? { done: rt.done, total: rt.total } : null };
}

async function fetchSource(mbid: string): Promise<ArtistSource> {
  const detail = await inBackground(() => getArtist(mbid));
  const { members, memberOf, collaborations } = normalizeArtistRelations(detail.relations);
  const rels: ArtistSource["rels"] = [
    ...members.map((m) => [m.mbid, "member"] as [string, "member"]),
    ...memberOf.map((m) => [m.mbid, "member"] as [string, "member"]),
    ...collaborations.map((m) => [m.mbid, "collab"] as [string, "collab"]),
  ];
  // ListenBrainz failing only costs the "similar" links of this artist.
  const similar = await getSimilarArtists(mbid, SIMILAR_LIMIT).catch(() => []);
  return {
    name: detail.name ?? null,
    genres: (detail.genres ?? []).map((x) => [x.name, x.count]),
    tags: (detail.tags ?? []).map((x) => [x.name, x.count]),
    rels,
    similar: similar.map((s) => [s.artist_mbid, Math.round(s.score * 1000) / 1000]),
    at: Date.now(),
  };
}

/**
 * Fetch what's missing, rebuild, store. Idempotent; returns how many
 * artists were fetched. Never throws.
 */
export async function refreshArtistGraph(): Promise<number> {
  if (rt.running) return 0;
  rt.running = true;
  let fetched = 0;
  try {
    const { listens } = await getListenHistory();
    const artists = graphArtists(listens, MIN_LISTENS, MAX_ARTISTS);
    const feats = featPairs(listens);
    const known = new Map<string, ArtistSource>();
    const raws = await sources.mget(artists.map((a) => a.mbid));
    raws.forEach((raw, i) => {
      const s = parseSource(raw);
      if (s) known.set(artists[i].mbid, s);
    });
    const missing = artists.filter((a) => !known.has(a.mbid));
    rt.total = artists.length;
    rt.done = known.size;

    // While collecting, only artists already fetched; at the end, everyone.
    const rebuild = async (all: boolean) => {
      const graph = buildArtistGraph(all ? artists : artists.filter((a) => known.has(a.mbid)), known, feats, Date.now());
      rt.graph = graph;
      rt.loaded = true;
      await stored.set(GRAPH_KEY, JSON.stringify(graph));
    };

    let failures = 0;
    for (const a of missing) {
      try {
        const src = await fetchSource(a.mbid);
        known.set(a.mbid, src);
        await sources.set(a.mbid, JSON.stringify(src), { ex: SOURCE_TTL_S });
        fetched++;
        failures = 0;
      } catch {
        if (++failures >= MAX_FAILURES_IN_A_ROW) break;
      }
      rt.done = known.size;
      if (fetched && fetched % REBUILD_EVERY === 0) await rebuild(false);
    }
    await rebuild(true);
    if (fetched) console.info(`[artist-graph] ${known.size}/${artists.length} artists, ${fetched} fetched`);
  } catch (err) {
    console.warn("[artist-graph] stopped:", err instanceof Error ? err.message : err);
  } finally {
    rt.running = false;
  }
  return fetched;
}
