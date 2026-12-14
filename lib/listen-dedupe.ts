/**
 * Hide the same listen submitted twice by two sources.
 *
 * Seen in the wild: a player scrobbling directly to ListenBrainz while
 * ListenBrainz's Last.fm importer re-imports the same plays. Each play
 * then exists twice, with different MSIDs and `listened_at` equal or
 * one second apart. ListenBrainz keeps both; Monochord shows one.
 *
 * Two listens are the same play when artist + title match (case and
 * spacing ignored) and they are at most `DUPLICATE_WINDOW_S` apart.
 * Direct submissions win over importer copies. Pure and client-safe.
 */

export const DUPLICATE_WINDOW_S = 5;

export interface DedupeFields {
  ts: number;
  artist: string;
  track: string;
  /** `additional_info.submission_client`, when known. */
  client?: string | null;
}

const norm = (s: string) => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

export function isImporterClient(client: string | null | undefined): boolean {
  return !!client && /import/i.test(client);
}

/** Keeps the input order (newest first expected). */
export function dedupeListens<T>(listens: T[], fields: (l: T) => DedupeFields): T[] {
  const kept: { item: T; f: DedupeFields; key: string }[] = [];
  for (const item of listens) {
    const f = fields(item);
    const key = `${norm(f.artist)}\u0000${norm(f.track)}`;
    let dupe = -1;
    // Only the last few kept listens can be within the window.
    for (let i = kept.length - 1; i >= 0; i--) {
      if (Math.abs(kept[i].f.ts - f.ts) > DUPLICATE_WINDOW_S) break;
      if (kept[i].key === key) {
        dupe = i;
        break;
      }
    }
    if (dupe === -1) kept.push({ item, f, key });
    else if (isImporterClient(kept[dupe].f.client) && !isImporterClient(f.client)) {
      kept[dupe] = { item, f, key };
    }
  }
  return kept.map((k) => k.item);
}

/** Field accessor for raw ListenBrainz listens. */
export function rawListenFields(l: {
  listened_at: number;
  track_metadata: {
    track_name: string;
    artist_name: string;
    additional_info?: Record<string, unknown> | null;
  };
}): DedupeFields {
  const client = l.track_metadata.additional_info?.submission_client;
  return {
    ts: l.listened_at,
    artist: l.track_metadata.artist_name,
    track: l.track_metadata.track_name,
    client: typeof client === "string" ? client : null,
  };
}
