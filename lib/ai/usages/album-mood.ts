import "server-only";

import { inBackground } from "@/lib/background-work";
import { getReleaseGroup } from "@/lib/clients/musicbrainz";
import { getListenHistory } from "@/lib/listen-history";
import { mergeTagsAndGenres } from "@/lib/merge-tags-genres";

import { runAi } from "../index";
import type { AiJobContext, AiJobOutcome } from "../jobs";
import { readAiResult, writeAiResult } from "../results";
import { ALBUM_MOOD_VERSION, albumMoodPrompt, albumMoodSchema, albumsForMood, cleanMoods } from "../usages-core";

/**
 * Usage 6: two to four mood words for the owner's most played albums,
 * shown under the tags on the album page (`albumMood`).
 */
const ALBUMS = 200;

const moodKey = (mbid: string) => `albumMood:${mbid}`;

/** Stored mood words in the visitor's language, or null. */
export async function albumMood(mbid: string, lang: string): Promise<string[] | null> {
  const stored = await readAiResult(moodKey(mbid), albumMoodSchema);
  if (!stored) return null;
  const words = cleanMoods(lang === "fr" ? stored.fr : stored.en);
  return words.length ? words : null;
}

export async function albumMoodJob({ maxCalls }: AiJobContext): Promise<AiJobOutcome> {
  const { listens } = await getListenHistory();
  let calls = 0;
  for (const album of albumsForMood(listens, ALBUMS)) {
    if (calls >= maxCalls) break;
    if (await readAiResult(moodKey(album.mbid), albumMoodSchema)) continue;
    const rg = await inBackground(() => getReleaseGroup(album.mbid)).catch(() => null);
    const tags = rg ? mergeTagsAndGenres(rg.tags, rg.genres, 12).map((t) => t.name) : [];
    const year = rg?.["first-release-date"]?.slice(0, 4) ?? null;
    const res = await runAi({
      usage: "albumMood",
      promptVersion: ALBUM_MOOD_VERSION,
      ...albumMoodPrompt({ ...album, title: rg?.title ?? album.title, year, tags }),
      schema: albumMoodSchema,
    });
    calls++;
    if (res.status !== "ok") return { calls, stopped: true };
    await writeAiResult(moodKey(album.mbid), { en: cleanMoods(res.value.en), fr: cleanMoods(res.value.fr) });
  }
  return { calls };
}
