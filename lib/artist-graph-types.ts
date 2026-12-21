/**
 * Shapes and constants of the owner's artist graph (the Relations page),
 * shared by the server code that builds it (`lib/artist-graph-core.ts`,
 * `lib/artist-graph-layout.ts`) and the browser code that draws it
 * (`lib/relations-view.ts`). Nothing but types and plain constants here,
 * so the browser bundle never pulls the graph libraries in.
 */

/**
 * Kinds of link, by index in a `GraphEdge`. New kinds go at the end: the
 * stored graph refers to them by position.
 */
export const EDGE_KINDS = ["genre", "collab", "member", "similar", "session"] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

/** Side of the square the layout lives in; its centre is (GRAPH_SPACE / 2, GRAPH_SPACE / 2). */
export const GRAPH_SPACE = 4096;

/** What the background job stores for one artist. */
export interface ArtistSource {
  /** MusicBrainz name. */
  name: string | null;
  /** MusicBrainz genres: [name, votes]. */
  genres: [string, number][];
  /** MusicBrainz tags (genres included): [name, votes]. */
  tags: [string, number][];
  /** Related artists from MusicBrainz: [mbid, kind]. */
  rels: [string, "collab" | "member"][];
  /** ListenBrainz similar artists: [mbid, score]. */
  similar: [string, number][];
  /** When it was fetched (unix ms). */
  at: number;
  /** 2 once the fields below are stored; older entries don't have them. */
  v?: 2;
  /** Year the person was born or the group formed, when MusicBrainz knows it. */
  begin?: number | null;
  /** ISO 3166-1 alpha-2 code of the artist's country. */
  country?: string | null;
  /** When ListenBrainz last answered about similar artists (unix ms); absent when it never did. */
  simAt?: number;
  /** Failed attempts at similar artists since the last answer. */
  simFails?: number;
}

export interface GraphArtist {
  mbid: string;
  name: string;
  listens: number;
  /** First listen (unix s). */
  first: number;
}

export interface GraphNode {
  /** MBID. */
  id: string;
  name: string;
  listens: number;
  /** Top genres, most voted first (at most 3). */
  genres: string[];
  /** Themes (non-genre tags), most voted first (at most 5). */
  themes: string[];
  /** Index in `communities`. */
  c: number;
  /**
   * Where the artist sits on the map (0..GRAPH_SPACE, y down). Artists
   * linked to nothing stay at 0,0: the page arranges them beside the map.
   */
  x: number;
  y: number;
  /** First listen (unix s). */
  first: number;
  /** Year the person was born or the group formed. */
  begin?: number;
  /** ISO 3166-1 alpha-2 country code. */
  country?: string;
}

/** [source node index, target node index, kind index in EDGE_KINDS, weight 0-1]. */
export type GraphEdge = [number, number, number, number];

export interface Community {
  /** Dominant genres, "rock" or "rock · indie rock"; "" when none. */
  label: string;
  size: number;
  listens: number;
  /** Its most played artists (node indexes), at most 3: they name a galaxy that has no genre. */
  lead: number[];
  /** Set on the group of artists linked to nothing (always the last one). */
  unlinked?: true;
}

export interface ArtistGraph {
  v: 2;
  builtAt: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
  communities: Community[];
  /** Themes held by at least two artists, most common first. */
  themes: [string, number][];
  /** Radius, in layout units, of the most played artist's point (see `nodeRadius`). */
  unit: number;
}

/** Smallest point, as a share of the biggest one's radius. */
const MIN_RADIUS_SHARE = 0.16;

/**
 * Radius of an artist's point in layout units: the square root of its
 * listens, so the area follows the listens, with a floor so an artist
 * played three times is still a point. The layout keeps these discs from
 * overlapping; the page draws them at the same size.
 */
export function nodeRadius(listens: number, topListens: number, unit: number): number {
  const share = topListens > 0 ? Math.sqrt(Math.max(0, listens) / topListens) : 0;
  return unit * (MIN_RADIUS_SHARE + (1 - MIN_RADIUS_SHARE) * Math.min(1, share));
}

/** Whether community `c` is the group of artists linked to nothing. */
export function isUnlinked(graph: { communities: readonly Pick<Community, "unlinked">[] }, c: number): boolean {
  return graph.communities[c]?.unlinked === true;
}
