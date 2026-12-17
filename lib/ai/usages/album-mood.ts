import "server-only";

import { inBackground } from "@/lib/background-work";
import { getReleaseGroup } from "@/lib/clients/musicbrainz";
import { getListenHistory } from "@/lib/listen-history";
import { mergeTagsAndGenres } from "@/lib/merge-tags-genres";

import { runAi } from "../index";
import type { AiJobContext, AiJobOutcome } from "../jobs";
import { readAiResult, writeAiResult } from "../results";
import { ALBUM_MOOD_VERSION, albumMoodPrompt, albumMoodSchema, albumsForMood, cleanMoods, storedMoodSchema } from "../usages-core";
import { aiTextLang } from "./site-lang";

/**
 * Usage 6: two to four mood words for the owner's most played albums,
 * shown under the tags on the album page (`albumMood`).
 */
const ALBUMS = 200;

const moodKey = (mbid: string) => `albumMood:${mbid}`;

/** Stored mood words (in the site's language, which `lang` names), or null. */
export async function albumMood(mbid: string): Promise<{ words: string[]; lang: string } | null> {
  const stored = await readAiResult(moodKey(mbid), storedMoodSchema);
  if (!stored) return null;
  const words = cleanMoods(stored.words);
  return words.length ? { words, lang: stored.lang } : null;
}

export async function albumMoodJob({ maxCalls }: AiJobContext): Promise<AiJobOutcome> {
  const { listens } = await getListenHistory();
  const lang = aiTextLang();
  let calls = 0;
  for (const album of albumsForMood(listens, ALBUMS)) {
    if (calls >= maxCalls) break;
    // Redone only when the site's language changed since.
    if ((await readAiResult(moodKey(album.mbid), storedMoodSchema))?.lang === lang) continue;
    const rg = await inBackground(() => getReleaseGroup(album.mbid)).catch(() => null);
    const tags = rg ? mergeTagsAndGenres(rg.tags, rg.genres, 12).map((t) => t.name) : [];
    const year = rg?.["first-release-date"]?.slice(0, 4) ?? null;
    const res = await runAi({
      usage: "albumMood",
      promptVersion: ALBUM_MOOD_VERSION,
      ...albumMoodPrompt({ ...album, title: rg?.title ?? album.title, year, tags }, lang),
      schema: albumMoodSchema,
    });
    calls++;
    if (res.status !== "ok") return { calls, stopped: true };
    await writeAiResult(moodKey(album.mbid), { lang, words: cleanMoods(res.value.words) });
  }
  return { calls };
}
