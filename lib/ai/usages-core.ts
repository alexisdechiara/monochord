/**
 * Pure parts of the AI usages: which items each job works on, the
 * prompts, the answer shapes and how an answer becomes something the
 * site can show. No I/O, so the rules are unit-tested
 * (`lib/ai/usages-core.test.ts`). The jobs that call the model live in
 * `lib/ai/usages/*` (server-only).
 *
 * Answers that visitors read are written once, in the site's language
 * (the instance's default language), to keep the token count down;
 * each stored answer records its language, and an answer in another
 * language is redone when the site's language changes. Nothing is
 * generated on a visit.
 */
import { z } from "zod";

import type { StoredListen } from "../listen-history-core.ts";
import { topsOf } from "../listen-aggregate.ts";
import { fold, LISTENS_PERIODS } from "../listens-query.ts";

const DAY = 86_400;

/** Short, stable fingerprint of a text (FNV-1a, 32 bits): tells a stored answer from a stale one. */
export function textFingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Keeps model-written text to plain prose: no markup, no runaway length. */
export function plainText(s: string, max: number): string {
  return s
    .replace(/<[^>]*>/g, "")
    .replace(/[*_`#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

const LANG_NAMES: Record<string, string> = { en: "English", fr: "French" };
export const langName = (code: string) => LANG_NAMES[code] ?? code;

// ── 4. Artist bio in the visitor's language ─────────────────────────────

export const ARTIST_BIO_VERSION = 1;
export const artistBioSchema = z.object({ text: z.string().min(1).max(6000) });

export function artistBioPrompt(input: { artist: string; extract: string; from: string; to: string }) {
  return {
    system:
      `You translate short encyclopedia summaries about musicians from ${langName(input.from)} into ${langName(input.to)}. ` +
      "Keep every fact, name, date and title exactly; add nothing; keep the neutral encyclopedic tone. " +
      "Album and song titles stay in their original language. Answer with the translation only.",
    prompt: `Artist: ${input.artist}\n\nSummary:\n${input.extract}`,
  };
}

/** Stored translation, keyed `artistBio:<mbid>:<lang>`. */
export const storedBioSchema = z.object({
  text: z.string(),
  from: z.string(),
  /** Fingerprint of the source extract: a changed Wikipedia summary is translated again. */
  source: z.string(),
});
export type StoredBio = z.infer<typeof storedBioSchema>;

// ── 5. Plain-words history search (owner only) ─────────────────────────

export const HISTORY_SEARCH_VERSION = 2;
export const historySearchSchema = z.object({
  period: z.enum(LISTENS_PERIODS),
  /** One of the artist names given in the prompt, or null. */
  artist: z.string().max(200).nullable(),
  /** Words to look for in track, artist and album names, or null. */
  text: z.string().max(100).nullable(),
});
export type HistorySearchAnswer = z.infer<typeof historySearchSchema>;

export function historySearchPrompt(question: string, artists: string[]) {
  return {
    system:
      "You turn a question about someone's music listening history into filters for their listening list. " +
      "Filters: period (today, 7d = last 7 days, 30d = last 30 days, 365d = last 365 days, all), artist (copy one name from the list exactly, or null), " +
      "text (a few words to find in track, artist or album names, or null). " +
      "Pick the narrowest period that covers the question; use all when no time is mentioned. " +
      "Prefer artist over text when the question names an artist from the list.",
    prompt: `Artists in the history (most played first):\n${artists.join("\n")}\n\nQuestion: ${question}`,
  };
}

/**
 * The answer as /listens query parameters. An artist the model made up
 * (not in the list) is dropped; text is trimmed to the page's limit.
 */
export function historySearchParams(answer: HistorySearchAnswer, artists: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (answer.period !== "all") out.period = answer.period;
  if (answer.artist) {
    const wanted = fold(answer.artist);
    const match = artists.find((a) => fold(a) === wanted);
    if (match) out.artist = match;
  }
  const text = answer.text ? plainText(answer.text, 100) : "";
  if (text) out.q = text;
  return out;
}

export const HISTORY_QUESTION_MAX = 300;

// ── 6. Album mood ───────────────────────────────────────────────────────

export const ALBUM_MOOD_VERSION = 2;
export const albumMoodSchema = z.object({ words: z.array(z.string().min(1).max(40)).min(1).max(4) });
export const storedMoodSchema = z.object({ lang: z.string(), words: z.array(z.string()) });
export type StoredMood = z.infer<typeof storedMoodSchema>;

export interface MoodAlbum {
  mbid: string;
  title: string;
  artist: string;
}

/** The owner's most played albums that have a release-group MBID. */
export function albumsForMood(listens: StoredListen[], limit: number): MoodAlbum[] {
  return topsOf(listens, limit * 2)
    .albums.filter((a) => a.release_group_mbid && a.release_group_name)
    .slice(0, limit)
    .map((a) => ({ mbid: a.release_group_mbid!, title: a.release_group_name, artist: a.artist_name }));
}

export function albumMoodPrompt(album: MoodAlbum & { year?: string | null; tags: string[] }, lang: string) {
  return {
    system:
      "You describe the mood of a music album in 2 to 4 short words or expressions (like melancholic, sunny, " +
      `late-night, high-energy), written in ${langName(lang)}. Lower case, no genres, no punctuation. ` +
      "If you don't know the album, infer from the artist and tags and stay cautious.",
    prompt:
      `Album: ${album.title}\nArtist: ${album.artist}` +
      (album.year ? `\nYear: ${album.year}` : "") +
      (album.tags.length ? `\nTags: ${album.tags.slice(0, 12).join(", ")}` : ""),
  };
}

/** Clean mood words for display: lower case, deduplicated, short. */
export function cleanMoods(words: string[]): string[] {
  const out: string[] = [];
  for (const w of words) {
    const c = plainText(w, 40).toLowerCase().replace(/[.,;:!?]+$/g, "");
    if (c && !out.includes(c)) out.push(c);
  }
  return out.slice(0, 4);
}

// ── 8. Why this discovery ───────────────────────────────────────────────

export const DISCOVERY_VERSION = 2;
export const discoverySchema = z.object({
  items: z
    .array(
      z.object({
        mbid: z.string(),
        text: z.string().min(1).max(400),
        /** Names from the owner's long-time artists that this one is close to. */
        related: z.array(z.string()).max(3),
      }),
    )
    .max(20),
});
export const storedDiscoverySchema = z.object({
  lang: z.string(),
  text: z.string(),
  related: z.array(z.string()),
  at: z.number(),
});
export type StoredDiscovery = z.infer<typeof storedDiscoverySchema>;

export interface Discovery {
  mbid: string;
  name: string;
  count: number;
  firstTs: number;
}

/**
 * Artists first heard in the last `windowDays` and already played at
 * least `minListens` times, most played first. Listens are newest first.
 */
export function newDiscoveries(
  listens: StoredListen[],
  nowTs: number,
  { windowDays = 60, minListens = 3, limit = 10 } = {},
): Discovery[] {
  const since = nowTs - windowDays * DAY;
  const seen = new Map<string, Discovery>();
  // Oldest first, so `firstTs` is the first listen ever.
  for (let i = listens.length - 1; i >= 0; i--) {
    const l = listens[i];
    const mbid = l.artistMbids[0];
    if (!mbid) continue;
    const d = seen.get(mbid);
    if (d) d.count++;
    else seen.set(mbid, { mbid, name: l.artist, count: 1, firstTs: l.ts });
  }
  return [...seen.values()]
    .filter((d) => d.firstTs >= since && d.firstTs <= nowTs && d.count >= minListens)
    .sort((a, b) => b.count - a.count || b.firstTs - a.firstTs)
    .slice(0, limit);
}

/** The owner's most played artists before `beforeTs`, by name. */
export function longTimeArtists(listens: StoredListen[], beforeTs: number, limit = 30): string[] {
  const start = listens.findIndex((l) => l.ts < beforeTs);
  if (start === -1) return [];
  return topsOf(listens.slice(start), limit).artists.map((a) => a.artist_name);
}

export function discoveryPrompt(
  items: Array<Discovery & { tags: string[] }>,
  known: string[],
  listener: string,
  lang: string,
) {
  return {
    system:
      "A music listener recently discovered some artists. For each one, explain in one or two short sentences " +
      "why it fits their taste, linking it to artists they have loved for a long time (from the given list only) " +
      `or to shared genres. Write in ${langName(lang)}. Write about the listener in the third ` +
      "person, calling them by their name. Don't invent facts about the artists; stay general when unsure. " +
      "Return the mbid you were given for each artist.",
    prompt:
      `Listener: ${listener}\n` +
      `Long-time favourite artists: ${known.join(", ") || "(none yet)"}\n\nNew artists:\n` +
      items
        .map((d) => `- mbid ${d.mbid}: ${d.name} (${d.count} listens)` + (d.tags.length ? `, tags: ${d.tags.slice(0, 8).join(", ")}` : ""))
        .join("\n"),
  };
}

/** Keeps only answers about the artists asked for, with related names from the known list. */
export function acceptDiscoveries(
  answer: z.infer<typeof discoverySchema>,
  asked: Discovery[],
  known: string[],
  at: number,
  lang: string,
): Array<[string, StoredDiscovery]> {
  const askedIds = new Set(asked.map((d) => d.mbid));
  const knownFolded = new Map(known.map((k) => [fold(k), k]));
  const out: Array<[string, StoredDiscovery]> = [];
  for (const item of answer.items) {
    if (!askedIds.has(item.mbid)) continue;
    const related = item.related.map((r) => knownFolded.get(fold(r))).filter((r): r is string => !!r);
    out.push([item.mbid, { lang, text: plainText(item.text, 400), related, at }]);
  }
  return out;
}

// ── 9. Listener portrait ────────────────────────────────────────────────

export const PORTRAIT_VERSION = 2;
/** Longest profile description the owner can save (and the AI can draft). */
export const PROFILE_DESCRIPTION_MAX = 600;
export const portraitSchema = z.object({ text: z.string().min(1).max(PROFILE_DESCRIPTION_MAX) });

/**
 * A description as the owner saves it: plain text, line breaks kept
 * (at most one blank line in a row), trimmed and capped.
 */
export function cleanDescription(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, PROFILE_DESCRIPTION_MAX);
}

export interface PortraitInput {
  name: string;
  listens12m: number;
  artists12m: string[];
  albums12m: string[];
  recentArtists: string[];
  archetypes: string[];
  genres: string[];
}

/**
 * Draft of the owner's profile description, written in the first person
 * as if by the owner, for them to edit before saving.
 */
export function portraitPrompt(input: PortraitInput, lang: string) {
  return {
    system:
      "Write a short profile description for a music listener's page, in 2 or 3 sentences (at most 70 words), " +
      "from their listening data. First person, as if they wrote it themselves. Mention a few artists by name. " +
      "No numbers beyond one rounded figure, no clichés, no emoji. " +
      `Write in ${langName(lang)}.`,
    prompt: [
      `Name: ${input.name}`,
      `Listens in the last 12 months: ${input.listens12m}`,
      `Top artists (12 months): ${input.artists12m.join(", ")}`,
      `Top albums (12 months): ${input.albums12m.join(", ")}`,
      `Most played this month: ${input.recentArtists.join(", ")}`,
      input.genres.length ? `Main genres: ${input.genres.join(", ")}` : "",
      input.archetypes.length ? `Listening habits: ${input.archetypes.join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

export function portraitInput(
  name: string,
  listens: StoredListen[],
  nowTs: number,
  extras: { archetypes?: string[]; genres?: string[] } = {},
): PortraitInput | null {
  const end12 = listens.findIndex((l) => l.ts < nowTs - 365 * DAY);
  const year = end12 === -1 ? listens : listens.slice(0, end12);
  if (year.length < 50) return null;
  const endMonth = listens.findIndex((l) => l.ts < nowTs - 30 * DAY);
  const month = endMonth === -1 ? listens : listens.slice(0, endMonth);
  const yearTops = topsOf(year, 12);
  return {
    name,
    listens12m: year.length,
    artists12m: yearTops.artists.map((a) => a.artist_name),
    albums12m: yearTops.albums.slice(0, 6).map((a) => `${a.release_group_name} (${a.artist_name})`),
    recentArtists: topsOf(month, 5).artists.map((a) => a.artist_name),
    archetypes: extras.archetypes ?? [],
    genres: extras.genres ?? [],
  };
}

