/**
 * Pure: who made a recording or a release, from MusicBrainz relations
 * (no server-only; tested in lib/mb-credits.test.ts).
 */

export interface CreditPerson {
  mbid: string;
  name: string;
  /** Instruments / vocal parts, as MusicBrainz names them. */
  details: string[];
}

export interface CreditGroup {
  /** Translated through `Entity.credits.<role>`; "other" keeps `rawType`. */
  role: CreditRole;
  rawType: string;
  people: CreditPerson[];
}

/** Credit roles in display order. */
export const CREDIT_ROLES = [
  "composer",
  "lyricist",
  "writer",
  "producer",
  "vocal",
  "instrument",
  "performer",
  "arranger",
  "conductor",
  "mix",
  "recording",
  "mastering",
  "other",
] as const;
export type CreditRole = (typeof CREDIT_ROLES)[number];

const ROLE_OF: Record<string, CreditRole> = {
  composer: "composer",
  lyricist: "lyricist",
  writer: "writer",
  librettist: "lyricist",
  producer: "producer",
  vocal: "vocal",
  instrument: "instrument",
  performer: "performer",
  "performing orchestra": "performer",
  arranger: "arranger",
  "instrument arranger": "arranger",
  "vocal arranger": "arranger",
  orchestrator: "arranger",
  conductor: "conductor",
  mix: "mix",
  "mix-DJ": "mix",
  recording: "recording",
  engineer: "recording",
  "sound": "recording",
  mastering: "mastering",
};

/** Relation types that say nothing about who made the music. */
const SKIP = new Set(["performance", "samples material", "remixer", "edit"]);

interface RawRel {
  type?: string;
  attributes?: string[];
  artist?: { id?: string; name?: string };
  work?: { relations?: unknown[] };
}

function add(groups: Map<string, CreditGroup>, rel: RawRel) {
  const id = rel.artist?.id;
  const name = rel.artist?.name;
  if (!rel.type || !id || !name || SKIP.has(rel.type)) return;
  const role = ROLE_OF[rel.type] ?? "other";
  const key = role === "other" ? `other:${rel.type}` : role;
  let g = groups.get(key);
  if (!g) {
    g = { role, rawType: rel.type, people: [] };
    groups.set(key, g);
  }
  // "additional", "guest", "lead"… describe the credit, not the part.
  const details = (rel.attributes ?? []).filter(
    (a) => !["additional", "guest", "solo", "co", "executive", "assistant", "associate"].includes(a),
  );
  const person = g.people.find((p) => p.mbid === id);
  if (person) {
    for (const d of details) if (!person.details.includes(d)) person.details.push(d);
  } else {
    g.people.push({ mbid: id, name, details });
  }
}

/**
 * Credit groups from a recording's (or release's) relations: artist
 * relations directly, plus the writers of the works it performs.
 */
export function creditsFromRelations(relations: readonly unknown[] | undefined): CreditGroup[] {
  const groups = new Map<string, CreditGroup>();
  for (const item of relations ?? []) {
    const rel = item as RawRel;
    if (rel?.artist) add(groups, rel);
    else if (rel?.work?.relations) {
      for (const w of rel.work.relations) {
        const wr = w as RawRel;
        if (wr?.artist) add(groups, wr);
      }
    }
  }
  return [...groups.values()].sort(
    (a, b) => CREDIT_ROLES.indexOf(a.role) - CREDIT_ROLES.indexOf(b.role),
  );
}

/** Labels and catalogue numbers of a release, deduplicated by label. */
export function releaseLabels(
  labelInfo: readonly { "catalog-number"?: string | null; label?: { id?: string; name?: string } | null }[] | undefined,
): { mbid: string; name: string; catalog: string | null }[] {
  const out: { mbid: string; name: string; catalog: string | null }[] = [];
  for (const li of labelInfo ?? []) {
    const id = li.label?.id;
    const name = li.label?.name;
    if (!id || !name || name === "[no label]") continue;
    const catalog = li["catalog-number"]?.trim() || null;
    const known = out.find((l) => l.mbid === id);
    if (known) {
      if (!known.catalog && catalog) known.catalog = catalog;
      continue;
    }
    out.push({ mbid: id, name, catalog });
  }
  return out;
}
