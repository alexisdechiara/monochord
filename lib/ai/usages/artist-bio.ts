import "server-only";

import { inBackground } from "@/lib/background-work";
import { artistsToWarm } from "@/lib/cache-warmup-core";
import { getArtist, partitionArtistRelations } from "@/lib/clients/musicbrainz";
import { findBioSource, getBiography, type WikipediaBio } from "@/lib/clients/wikipedia";
import { LOCALES } from "@/lib/i18n/config";
import { getListenHistory } from "@/lib/listen-history";

import { runAi } from "../index";
import type { AiJobContext, AiJobOutcome } from "../jobs";
import { readAiResult, writeAiResult } from "../results";
import {
  ARTIST_BIO_VERSION,
  artistBioPrompt,
  artistBioSchema,
  plainText,
  storedBioSchema,
  textFingerprint,
} from "../usages-core";

/**
 * Usage 4: the Wikipedia summary of the owner's most played artists,
 * translated into each interface language that has no article of its
 * own. The artist page reads the stored translation (`translatedBio`).
 */
const ARTISTS = 120;

const bioKey = (mbid: string, lang: string) => `artistBio:${mbid}:${lang}`;

/** Translation of `bio` into `lang` when one was made from this very text. */
export async function translatedBio(mbid: string, lang: string, bio: WikipediaBio): Promise<string | null> {
  if (bio.lang === lang) return null;
  const stored = await readAiResult(bioKey(mbid, lang), storedBioSchema);
  if (!stored || stored.source !== textFingerprint(bio.extract)) return null;
  return stored.text;
}

export async function artistBioJob({ maxCalls }: AiJobContext): Promise<AiJobOutcome> {
  const { listens } = await getListenHistory();
  const artists = artistsToWarm(listens, Math.floor(Date.now() / 1000), ARTISTS);
  let calls = 0;
  for (const a of artists) {
    if (calls >= maxCalls) break;
    const artist = await inBackground(() => getArtist(a.mbid)).catch(() => null);
    if (!artist) continue;
    const { urls } = partitionArtistRelations(artist);
    for (const lang of LOCALES) {
      if (calls >= maxCalls) break;
      const source = findBioSource(urls, lang);
      if (!source) continue;
      const bio = await inBackground(() => getBiography(source, lang)).catch(() => null);
      if (!bio || bio.lang === lang || !bio.extract.trim()) continue;
      const fingerprint = textFingerprint(bio.extract);
      const stored = await readAiResult(bioKey(a.mbid, lang), storedBioSchema);
      if (stored?.source === fingerprint) continue;
      const res = await runAi({
        usage: "artistBio",
        promptVersion: ARTIST_BIO_VERSION,
        ...artistBioPrompt({ artist: artist.name, extract: bio.extract, from: bio.lang, to: lang }),
        schema: artistBioSchema,
      });
      calls++;
      if (res.status !== "ok") return { calls, stopped: true };
      await writeAiResult(bioKey(a.mbid, lang), {
        text: plainText(res.value.text, 6000),
        from: bio.lang,
        source: fingerprint,
      });
    }
  }
  return { calls };
}
