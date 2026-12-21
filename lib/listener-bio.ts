import "server-only";

import { getUserTopArtists } from "@/lib/clients/listenbrainz";

/**
 * Auto-generated listener bio.
 *
 * Picks the artists that stand out in the owner's listening this
 * month, for a short "currently spinning …" line.
 *
 * Scope is intentionally narrow: just the "currently spinning"
 * clause. Lifetime / month stats — total plays, distinct artists,
 * streak, listening-since year — live on the milestone chip strip
 * (`<ListenerMilestones>`), not in this sentence, so the two
 * surfaces don't restate the same numbers.
 *
 * Stateless by design — derived live from `/stats/user/<name>/*`
 * endpoints the existing Stats page reads. Not cached here: the
 * ListenBrainz client keeps the answers (and the last good one for an
 * outage). A cache around the result used to keep "nothing to say" for
 * a whole day after a single failed call.
 *
 * The return is structured (the standout artists) rather than a
 * sentence so the renderer can translate it and link each name.
 *
 * Drops to null when no "currently spinning" artist clears the
 * differentiation threshold (cold users with flat distributions).
 */

export interface BioArtist {
  name: string;
  mbid: string | null;
}

/** The standout artists of the month; the sentence itself is written
 *  by the renderer in the visitor's language. */
export interface ListenerBio {
  artists: BioArtist[];
}

/**
 * Inclusive lower bound on a "currently spinning" artist's monthly
 * play count, expressed as a multiple of the median monthly play
 * count across the user's top-25. Without this filter every new
 * user with a flat play distribution would read as "currently
 * spinning X, Y, Z" when really they're spinning everything
 * equally.
 */
const TOP_ARTIST_MEDIAN_MULTIPLIER = 1.5;

interface RawSnapshot {
  topArtists: Array<{
    artist_name: string;
    artist_mbid?: string | null;
    listen_count: number;
  }>;
}

async function fetchSnapshot(name: string): Promise<RawSnapshot | null> {
  const topArtists = await getUserTopArtists(name, "month", 25).catch(() => []);
  if (topArtists.length === 0) return null;
  return { topArtists };
}

function composeBio(snapshot: RawSnapshot): ListenerBio | null {
  // "Currently spinning" clause — top 1–3 artists this month, but
  // only those that meaningfully stand out from the user's median.
  // Volume + streak clauses live on the milestone chip strip, not
  // here.
  const counts = snapshot.topArtists.map((a) => a.listen_count);
  const sortedCounts = counts.slice().sort((a, b) => a - b);
  const median =
    sortedCounts.length === 0
      ? 0
      : sortedCounts[Math.floor(sortedCounts.length / 2)];
  const threshold = Math.max(2, median * TOP_ARTIST_MEDIAN_MULTIPLIER);
  const standouts = snapshot.topArtists
    .filter((a) => a.listen_count >= threshold)
    .slice(0, 3);

  if (standouts.length === 0) return null;

  return {
    artists: standouts.map((a) => ({
      name: a.artist_name,
      mbid: a.artist_mbid ?? null,
    })),
  };
}

/**
 * Public entry point: `null` when no clause can be composed (cold
 * user, ListenBrainz outage with nothing kept) — callers fall through
 * to no-bio rendering.
 */
export async function getListenerBio(
  name: string,
): Promise<ListenerBio | null> {
  if (!name) return null;
  const snapshot = await fetchSnapshot(name);
  return snapshot ? composeBio(snapshot) : null;
}
