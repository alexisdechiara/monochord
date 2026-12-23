import "server-only";

import { inBackground } from "@/lib/background-work";
import { getArtist } from "@/lib/clients/musicbrainz";
import { normalizeArtistRelations } from "@/lib/artist-relations";
import { getSimilarArtistsOrNull } from "@/lib/clients/listenbrainz";
import { createJsonKv } from "@/lib/json-kv";
import { getListenHistory } from "@/lib/listen-history";
import {
  buildArtistGraph,
  featPairs,
  graphArtists,
  sessionPairs,
  type ArtistGraph,
  type ArtistSource,
  type GraphArtist,
} from "@/lib/artist-graph-core";
import { layoutArtistGraphAsync, layoutPositions } from "@/lib/artist-graph-layout";
import type { StoredListen } from "@/lib/listen-history-core";
import { genreIndex, type GenreIndex } from "@/lib/listens-query";

/**
 * The Relations page's graph. A background job (run after the cache
 * warm-up, `lib/cache-warmup.ts`) fetches, for each artist of the owner's
 * history, its MusicBrainz genres, tags, artist relations, year and
 * country (in the queue's background lane) and its ListenBrainz similar
 * artists, keeps them in the `kv` store `artist-graph-sources` (30 days),
 * then builds the graph (`lib/artist-graph-core.ts`), places the artists
 * (`lib/artist-graph-layout.ts`, starting from the previous map so it only
 * shifts) and stores the result in `artist-graph`. The graph is rebuilt
 * every 100 new artists, so the page fills in while the first collection
 * runs (about a second per artist).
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
/** Stop asking ListenBrainz for the rest of a run after this many failures in a row. */
const MAX_SIMILAR_FAILURES_IN_A_ROW = 5;
/** Runs that may ask again for an artist's similar artists after ListenBrainz failed. */
const SIMILAR_RETRIES = 3;
/** At most one ListenBrainz call a second, whatever the MusicBrainz cache answers. */
const SIMILAR_SPACING_MS = 1000;

const sources = createJsonKv("artist-graph-sources.json");
const stored = createJsonKv("artist-graph.json");
const GRAPH_KEY = "graph";

export type ArtistGraphStatus = "empty" | "building" | "ready";

const KEY = Symbol.for("monochord.artist-graph");
interface Runtime {
  running: boolean;
  done: number;
  total: number;
  graph: ArtistGraph | null;
  /** Layout units per ForceAtlas2 unit of `graph`'s map: the next layout starts from it. */
  scale: number;
  loaded: boolean;
  /** What is stored was written by an older version: it is redrawn on the first visit. */
  stale: boolean;
  upgrade: Promise<void> | null;
  lastSimilarAt: number;
}
const g = globalThis as unknown as { [KEY]?: Runtime };
const rt = (g[KEY] ??= {
  running: false,
  done: 0,
  total: 0,
  graph: null,
  scale: 0,
  loaded: false,
  stale: false,
  upgrade: null,
  lastSimilarAt: 0,
});

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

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
    const parsed = raw ? (JSON.parse(raw) as { graph?: ArtistGraph; scale?: number }) : null;
    const graph = parsed?.graph;
    if (graph?.v === 2 && Array.isArray(graph.nodes) && Array.isArray(graph.communities)) {
      rt.graph = graph;
      rt.scale = typeof parsed?.scale === "number" ? parsed.scale : 0;
    } else {
      rt.graph = null;
      rt.stale = !!raw;
    }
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
  // A graph stored by an older version: redraw it now from what is stored, without waiting for the next run.
  if (!graph && rt.stale && !rt.running && !rt.upgrade) {
    rt.upgrade = redraw().finally(() => {
      rt.upgrade = null;
      rt.stale = false;
    });
  }
  const busy = rt.running || !!rt.upgrade;
  const status: ArtistGraphStatus = busy ? "building" : graph && graph.nodes.length ? "ready" : "empty";
  return { graph, status, progress: rt.running ? { done: rt.done, total: rt.total } : null };
}

/** Whether an artist has a point on the map, for a link to it. Reads what is stored, starts nothing. */
export async function isOnArtistMap(mbid: string): Promise<boolean> {
  const graph = await loadGraph().catch(() => null);
  const id = mbid.toLowerCase();
  return !!graph?.nodes.some((n) => n.id.toLowerCase() === id);
}

/** Genres by artist, for a filter (`lib/listens-query.ts`). Reads what is stored, starts nothing. */
export async function artistGenres(): Promise<GenreIndex> {
  const graph = await loadGraph().catch(() => null);
  if (genresOf.graph !== graph) {
    genresOf.graph = graph;
    genresOf.index = genreIndex(graph?.nodes ?? []);
  }
  return genresOf.index;
}
/** The index of the last graph read: a new graph is a new object. */
const genresOf: { graph: ArtistGraph | null; index: GenreIndex } = { graph: null, index: new Map() };

/** The artists of the history, what is stored about them, and how to build the graph from it. */
async function collect(): Promise<{
  artists: GraphArtist[];
  known: Map<string, ArtistSource>;
  rebuild: (all: boolean) => Promise<void>;
}> {
  const { listens } = await getListenHistory();
  const artists = graphArtists(listens, MIN_LISTENS, MAX_ARTISTS);
  const feats = featPairs(listens);
  const known = new Map<string, ArtistSource>();
  const raws = await sources.mget(artists.map((a) => a.mbid));
  raws.forEach((raw, i) => {
    const s = parseSource(raw);
    if (s) known.set(artists[i].mbid, s);
  });
  // While collecting, only artists already fetched; at the end, everyone.
  const rebuild = (all: boolean) => build(all ? artists : artists.filter((a) => known.has(a.mbid)), known, feats, listens);
  return { artists, known, rebuild };
}

async function build(
  artists: GraphArtist[],
  known: ReadonlyMap<string, ArtistSource>,
  feats: ReadonlyMap<string, number>,
  listens: StoredListen[],
): Promise<void> {
  const together = sessionPairs(listens, artists);
  await tick();
  const graph = buildArtistGraph(artists, known, feats, Date.now(), together);
  await tick();
  const previous = rt.graph && rt.scale > 0 ? { positions: layoutPositions(rt.graph), scale: rt.scale } : null;
  const scale = await layoutArtistGraphAsync(graph, previous);
  rt.graph = graph;
  rt.scale = scale;
  rt.loaded = true;
  await stored.set(GRAPH_KEY, JSON.stringify({ graph, scale }));
}

async function redraw(): Promise<void> {
  try {
    const { known, rebuild } = await collect();
    if (known.size) await rebuild(false);
  } catch (err) {
    console.warn("[artist-graph] redraw failed:", err instanceof Error ? err.message : err);
  }
}

type Similar = Pick<ArtistSource, "similar" | "simAt" | "simFails">;

/**
 * An artist's similar artists. When ListenBrainz doesn't answer, what an
 * earlier fetch got is kept and the failure counted, so a later run asks
 * again (a few times) instead of leaving the artist without those links
 * for a month.
 */
async function fetchSimilar(mbid: string, old: ArtistSource | undefined, ask: boolean): Promise<Similar & { failed: boolean }> {
  if (ask) {
    const wait = rt.lastSimilarAt + SIMILAR_SPACING_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    rt.lastSimilarAt = Date.now();
    const list = await getSimilarArtistsOrNull(mbid, SIMILAR_LIMIT).catch(() => null);
    if (list) {
      return {
        similar: list.map((s) => [s.artist_mbid, Math.round(s.score * 1000) / 1000]),
        simAt: Date.now(),
        failed: false,
      };
    }
  }
  return {
    similar: old?.similar ?? [],
    simAt: old?.simAt,
    simFails: ask ? (old?.simFails ?? 0) + 1 : old?.simFails,
    failed: ask,
  };
}

async function fetchSource(
  mbid: string,
  old: ArtistSource | undefined,
  askSimilar: boolean,
): Promise<{ source: ArtistSource; similarFailed: boolean }> {
  const detail = await inBackground(() => getArtist(mbid));
  const { members, memberOf, collaborations } = normalizeArtistRelations(detail.relations);
  const rels: ArtistSource["rels"] = [
    ...members.map((m) => [m.mbid, "member"] as [string, "member"]),
    ...memberOf.map((m) => [m.mbid, "member"] as [string, "member"]),
    ...collaborations.map((m) => [m.mbid, "collab"] as [string, "collab"]),
  ];
  const year = Number(/^\d{4}/.exec(detail["life-span"]?.begin ?? "")?.[0]);
  // ListenBrainz failing only costs the "similar" links of this artist, and only until it is asked again.
  const { failed, ...similar } = await fetchSimilar(mbid, old, askSimilar);
  return {
    source: {
      v: 2,
      name: detail.name ?? null,
      genres: (detail.genres ?? []).map((x) => [x.name, x.count]),
      tags: (detail.tags ?? []).map((x) => [x.name, x.count]),
      rels,
      begin: Number.isFinite(year) && year > 0 ? year : null,
      country: /^[A-Z]{2}$/.test(detail.country ?? "") ? detail.country! : null,
      ...similar,
      at: Date.now(),
    },
    similarFailed: failed,
  };
}

/**
 * Fetch what's missing or outdated, rebuild, store. Idempotent; returns
 * how many artists were fetched. Never throws.
 */
export async function refreshArtistGraph(): Promise<number> {
  if (rt.running) return 0;
  if (rt.upgrade) await rt.upgrade;
  rt.running = true;
  let fetched = 0;
  try {
    const { artists, known, rebuild } = await collect();
    // Never fetched; then fetched before the year and country were kept (the stored entry serves meanwhile).
    const missing = artists.filter((a) => !known.has(a.mbid));
    const outdated = artists.filter((a) => known.has(a.mbid) && known.get(a.mbid)!.v !== 2);
    const unanswered = artists.filter((a) => {
      const s = known.get(a.mbid);
      return s?.v === 2 && s.simAt === undefined && (s.simFails ?? 0) < SIMILAR_RETRIES;
    });
    rt.total = artists.length;
    rt.done = known.size;

    // No map yet (first run, or one stored by an older version): draw one from what is known before fetching.
    if (!(await loadGraph()) && known.size) await rebuild(false);

    const save = async (mbid: string, source: ArtistSource) => {
      known.set(mbid, source);
      await sources.set(mbid, JSON.stringify(source), { ex: SOURCE_TTL_S });
      fetched++;
      rt.done = known.size;
      if (fetched % REBUILD_EVERY === 0) await rebuild(false);
    };

    let failures = 0;
    let similarFailures = 0;
    const similarUp = () => similarFailures < MAX_SIMILAR_FAILURES_IN_A_ROW;
    for (const a of [...missing, ...outdated]) {
      try {
        const asked = similarUp();
        const { source, similarFailed } = await fetchSource(a.mbid, known.get(a.mbid), asked);
        if (asked) similarFailures = similarFailed ? similarFailures + 1 : 0;
        failures = 0;
        await save(a.mbid, source);
      } catch {
        if (++failures >= MAX_FAILURES_IN_A_ROW) break;
      }
    }
    for (const a of unanswered) {
      if (!similarUp()) break;
      const old = known.get(a.mbid)!;
      const { failed, ...similar } = await fetchSimilar(a.mbid, old, true);
      similarFailures = failed ? similarFailures + 1 : 0;
      await save(a.mbid, { ...old, ...similar });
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
