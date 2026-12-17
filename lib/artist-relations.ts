/**
 * Pure normalisation of MusicBrainz artist-artist relations (no
 * server-only; tested in lib/artist-relations.test.ts). Shared by the
 * artist page's "Related artists" list and the artist-relations graph.
 */

/** The shape of one MusicBrainz artist relation (subset we read). */
export interface RawArtistRelation {
  type?: string;
  direction?: "forward" | "backward";
  begin?: string | null;
  end?: string | null;
  ended?: boolean | null;
  attributes?: string[];
  artist?: { id?: string; name?: string };
}

export interface NormalizedRelation {
  mbid: string;
  name: string;
  /** MusicBrainz relation type, unchanged ("supporting musician"…). */
  type: string;
  direction: "forward" | "backward";
  attributes: string[];
  begin: string | null;
  end: string | null;
  ended: boolean;
}

/**
 * Artist-artist relation types with a translated label
 * (`Entity.relations.<id>`). Anything else keeps its raw type and is
 * shown under "other".
 */
export const ARTIST_RELATION_TYPES = {
  "member of band": "memberOfBand",
  collaboration: "collaboration",
  "supporting musician": "supportingMusician",
  "vocal supporting musician": "supportingMusician",
  "instrumental supporting musician": "supportingMusician",
  subgroup: "subgroup",
  founder: "founder",
  "is person": "isPerson",
  sibling: "family",
  parent: "family",
  married: "partner",
  "involved with": "partner",
  tribute: "tribute",
  teacher: "teacher",
  "conductor position": "conductor",
  "voice actor": "voiceActor",
  "artist rename": "rename",
} as const satisfies Record<string, string>;

export type ArtistRelationLabelId =
  (typeof ARTIST_RELATION_TYPES)[keyof typeof ARTIST_RELATION_TYPES] | "other";

/** The label id of a relation type ("other" when unknown). */
export function relationLabelId(type: string): ArtistRelationLabelId {
  return (ARTIST_RELATION_TYPES as Record<string, ArtistRelationLabelId>)[type] ?? "other";
}

/**
 * Splits an artist's relations: `members` (people in this group),
 * `memberOf` (groups this artist is in), `collaborations`, and `related`
 * (everything else, raw type kept). URL, label and event relations are
 * skipped.
 */
export function normalizeArtistRelations(relations: readonly unknown[] | undefined): {
  members: NormalizedRelation[];
  memberOf: NormalizedRelation[];
  collaborations: NormalizedRelation[];
  related: NormalizedRelation[];
} {
  const out = {
    members: [] as NormalizedRelation[],
    memberOf: [] as NormalizedRelation[],
    collaborations: [] as NormalizedRelation[],
    related: [] as NormalizedRelation[],
  };
  for (const item of relations ?? []) {
    const rel = item as RawArtistRelation;
    const id = rel?.artist?.id;
    const name = rel?.artist?.name;
    if (!rel?.type || !id || !name) continue;
    const entry: NormalizedRelation = {
      mbid: id,
      name,
      type: rel.type,
      direction: rel.direction === "backward" ? "backward" : "forward",
      attributes: rel.attributes ?? [],
      begin: rel.begin ?? null,
      end: rel.end ?? null,
      ended: rel.ended === true,
    };
    if (rel.type === "member of band") {
      (entry.direction === "backward" ? out.members : out.memberOf).push(entry);
    } else if (rel.type === "collaboration") {
      out.collaborations.push(entry);
    } else {
      out.related.push(entry);
    }
  }
  return out;
}

/**
 * One row per related artist for the artist page: collaborations then
 * other relations, deduplicated by MBID (the first relation wins its
 * label), at most `limit`.
 */
export function relatedArtistRows(
  rels: ReturnType<typeof normalizeArtistRelations>,
  limit = 12,
): { mbid: string; name: string; label: ArtistRelationLabelId }[] {
  const seen = new Set<string>();
  const rows: { mbid: string; name: string; label: ArtistRelationLabelId }[] = [];
  for (const r of [...rels.collaborations, ...rels.related]) {
    if (seen.has(r.mbid)) continue;
    seen.add(r.mbid);
    rows.push({ mbid: r.mbid, name: r.name, label: relationLabelId(r.type) });
    if (rows.length >= limit) break;
  }
  return rows;
}

/** A label (record company) the artist was signed to. */
export interface ArtistLabel {
  mbid: string;
  name: string;
  begin: string | null;
  end: string | null;
}

/** Labels from an artist's label relations ("recording contract"), deduplicated. */
export function artistLabels(relations: readonly unknown[] | undefined, limit = 8): ArtistLabel[] {
  const seen = new Set<string>();
  const out: ArtistLabel[] = [];
  for (const item of relations ?? []) {
    const rel = item as { type?: string; label?: { id?: string; name?: string }; begin?: string | null; end?: string | null };
    const id = rel?.label?.id;
    const name = rel?.label?.name;
    if (rel?.type !== "recording contract" || !id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ mbid: id, name, begin: rel.begin ?? null, end: rel.end ?? null });
    if (out.length >= limit) break;
  }
  return out;
}
