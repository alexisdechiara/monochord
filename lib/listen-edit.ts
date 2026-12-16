/**
 * Rules for correcting a listen (pure, client-safe). ListenBrainz has
 * no edit endpoint: the corrected copy is sent at the same time, then
 * the old listen is deleted. These helpers check the owner's input.
 */

/** ListenBrainz rejects longer text fields. */
export const LISTEN_FIELD_MAX = 1000;

export interface ListenEdit {
  track: string;
  artist: string;
  /** null = no album. */
  release: string | null;
}

/** Trim and check the fields; null when track or artist is empty or a field is too long. */
export function parseListenEdit(input: {
  track?: unknown;
  artist?: unknown;
  release?: unknown;
}): ListenEdit | null {
  const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
  const track = clean(input.track);
  const artist = clean(input.artist);
  const release = clean(input.release);
  if (!track || !artist) return null;
  if ([track, artist, release].some((v) => v.length > LISTEN_FIELD_MAX)) return null;
  return { track, artist, release: release || null };
}

/** True when the edit changes nothing (no request is sent then). */
export function isUnchanged(edit: ListenEdit, current: ListenEdit): boolean {
  return (
    edit.track === current.track &&
    edit.artist === current.artist &&
    (edit.release ?? null) === (current.release ?? null)
  );
}
