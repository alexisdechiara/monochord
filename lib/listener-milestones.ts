import "server-only";

import { unstable_cache } from "next/cache";
import {
  getListeningActivity,
  getUserDistinctArtistCount,
  getUserListenCount,
} from "@/lib/clients/listenbrainz";

/**
 * Listener milestone chips.
 *
 * Quantitative chips that read as "what has this person done as a
 * listener?" — total plays, distinct artists, current streak,
 * listening-since year. Pairs with the qualitative archetype chips
 * (Night owl, Discoverer, etc.); together they give the profile
 * header a stats-plus-personality identity strip without the user
 * writing anything.
 *
 * Stateless: pulls from the same /stats/user/<name>/* endpoints
 * the Stats page already reads, all cached for 24h via
 * `unstable_cache`. Empty / cold users get zero chips — the
 * thresholds below ensure we never label a brand-new account
 * with embarrassing milestones like "5 plays".
 */

/** A streak shorter than this isn't worth a chip. */
export const STREAK_CHIP_MIN = 7;

export type MilestoneId = "totalPlays" | "distinctArtists" | "streak" | "listeningSince";

export interface Milestone {
  /** Message key under `Milestones.<id>` (label + why). */
  id: MilestoneId;
  /** The number behind the chip (plays, artists, days, or a year). */
  value: number;
}

interface RawData {
  totalPlays: number;
  /** LB's `total_artist_count` — exact lifetime distinct-artist count,
   *  or null when LB didn't include the field (older deployments) so
   *  we skip the chip rather than render a misleading "0 artists". */
  distinctArtists: number | null;
  currentStreakDays: number;
  /** Year of the user's first non-empty listening-activity bucket,
   *  or null when we can't determine it from the all-time data. */
  firstListenYear: number | null;
}

async function fetchData(name: string): Promise<RawData> {
  const [activityAllTime, activityMonth, distinctArtists, liveListenCount] =
    await Promise.all([
      getListeningActivity(name, "all_time").catch(
        () => [] as Awaited<ReturnType<typeof getListeningActivity>>,
      ),
      getListeningActivity(name, "month").catch(
        () => [] as Awaited<ReturnType<typeof getListeningActivity>>,
      ),
      // LB exposes the exact lifetime distinct-artist count as
      // `total_artist_count` on the top-artists payload. Use the
      // count=1 variant so we don't pull 500 artist rows just to
      // count them. Returns null on outage / older LB; we treat
      // null as "unknown" and skip the chip.
      getUserDistinctArtistCount(name, "all_time"),
      // Live lifetime count — the real-time figure the LB website
      // shows. Null on outage; we fall back to the stats bucket sum.
      getUserListenCount(name),
    ]);

  // Total plays prefers LB's live listen-count endpoint so the chip
  // matches the website. The /stats/* pipeline (the bucket sum below)
  // is batch-recomputed on a schedule and trails real time, so it's
  // only the fallback when the live endpoint is unavailable. LB's
  // listening-activity for `range=all_time` returns one bucket per
  // year, so summing them is the lifetime total.
  const bucketSum = activityAllTime.reduce(
    (s, b) => s + (b.listen_count ?? 0),
    0,
  );
  const totalPlays = liveListenCount ?? bucketSum;

  // First listen year = oldest bucket with listen_count > 0.
  // Buckets arrive ordered oldest → newest; walk forward to find
  // the first non-empty one. Convert from_ts (unix seconds) to year.
  let firstListenYear: number | null = null;
  for (const b of activityAllTime) {
    if ((b.listen_count ?? 0) > 0) {
      firstListenYear = new Date(b.from_ts * 1000).getUTCFullYear();
      break;
    }
  }

  // Current streak = trailing run of consecutive non-empty daily
  // buckets in the past-month activity. Same shape as the bio's
  // streak computation.
  let currentStreakDays = 0;
  for (let i = activityMonth.length - 1; i >= 0; i--) {
    if ((activityMonth[i].listen_count ?? 0) > 0) currentStreakDays++;
    else break;
  }

  return {
    totalPlays,
    distinctArtists,
    currentStreakDays,
    firstListenYear,
  };
}

function composeMilestones(data: RawData): Milestone[] {
  const out: Milestone[] = [];

  if (data.totalPlays >= 500) {
    out.push({ id: "totalPlays", value: data.totalPlays });
  }

  if (data.distinctArtists !== null && data.distinctArtists >= 50) {
    // LB exposes the exact count via `total_artist_count`, so the
    // chip is precise — no more ">500 artists" floor.
    out.push({ id: "distinctArtists", value: data.distinctArtists });
  }

  if (data.currentStreakDays >= STREAK_CHIP_MIN) {
    out.push({ id: "streak", value: data.currentStreakDays });
  }

  if (data.firstListenYear) {
    const yearsAgo = new Date().getUTCFullYear() - data.firstListenYear;
    if (yearsAgo >= 1) {
      out.push({ id: "listeningSince", value: data.firstListenYear });
    }
  }

  return out;
}

export async function getListenerMilestones(
  name: string,
): Promise<Milestone[]> {
  if (!name) return [];
  const cached = unstable_cache(
    async () => composeMilestones(await fetchData(name)),
    // v4 — total-plays chip now reads LB's live listen-count
    // endpoint instead of summing the lagging /stats bucket sum,
    // so the number matches the LB website. Bumping the key evicts
    // v3 entries still holding the stale stats-derived total.
    ["listener-milestones-v5", name.toLowerCase()],
    {
      revalidate: 86400,
      tags: [`listener-milestones:${name.toLowerCase()}`],
    },
  );
  return cached();
}
