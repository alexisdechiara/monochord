/**
 * "Fact of the day" for the overview: every fact the history supports
 * today, then one picked by the date so it changes daily but stays the
 * same all day for every visitor. Pure: returns ids + params, the card
 * writes the sentence through messages.
 */

export interface InsightArtist {
  name: string;
  mbid: string | null;
}

export type Insight =
  | { id: "streakRecord"; current: number; longest: number; left: number }
  | { id: "streakIsRecord"; days: number }
  | { id: "weekChange"; count: number; previous: number; percent: number }
  | { id: "onThisDay"; years: number; artist: InsightArtist; count: number }
  | { id: "anniversary"; years: number; artist: InsightArtist }
  | { id: "rediscover"; artist: InsightArtist; lastTs: number; count: number }
  | { id: "topShare"; artist: InsightArtist; percent: number }
  | { id: "peakHour"; hour: number };

export interface InsightInput {
  /** "YYYY-MM-DD", local: the seed of the daily pick. */
  today: string;
  streak?: { current: number; longest: number };
  week?: { count: number; previous: number };
  onThisDay?: { yearsAgo: number; count: number; artist?: InsightArtist } | null;
  anniversary?: { years: number; inDays: number; artist: InsightArtist } | null;
  rediscover?: { artist: InsightArtist; lastTs: number; count: number } | null;
  topArtist?: { artist: InsightArtist; count: number; total: number } | null;
  peakHour?: number | null;
}

/** Facts worth telling today, most specific first. */
export function insightCandidates(input: InsightInput): Insight[] {
  const out: Insight[] = [];
  const s = input.streak;
  if (s && s.current >= 3 && s.longest > 0) {
    if (s.current >= s.longest) out.push({ id: "streakIsRecord", days: s.current });
    else if (s.longest - s.current <= 5)
      out.push({ id: "streakRecord", current: s.current, longest: s.longest, left: s.longest - s.current });
  }
  const a = input.anniversary;
  if (a && a.inDays === 0 && a.years >= 1) out.push({ id: "anniversary", years: a.years, artist: a.artist });
  const d = input.onThisDay;
  if (d && d.artist && d.yearsAgo >= 1) out.push({ id: "onThisDay", years: d.yearsAgo, artist: d.artist, count: d.count });
  const w = input.week;
  if (w && w.previous >= 10) {
    const percent = Math.round(((w.count - w.previous) / w.previous) * 100);
    if (Math.abs(percent) >= 25) out.push({ id: "weekChange", count: w.count, previous: w.previous, percent });
  }
  const r = input.rediscover;
  if (r) out.push({ id: "rediscover", artist: r.artist, lastTs: r.lastTs, count: r.count });
  const t = input.topArtist;
  if (t && t.total >= 50) {
    const percent = Math.round((t.count / t.total) * 100);
    if (percent >= 5) out.push({ id: "topShare", artist: t.artist, percent });
  }
  if (input.peakHour != null) out.push({ id: "peakHour", hour: input.peakHour });
  return out;
}

/** Small stable hash of the day key (FNV-1a). */
function daySeed(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** One fact for today, or null when the history supports none. */
export function dailyInsight(input: InsightInput): Insight | null {
  const all = insightCandidates(input);
  if (all.length === 0) return null;
  return all[daySeed(input.today) % all.length];
}
