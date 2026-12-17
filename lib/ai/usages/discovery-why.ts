import "server-only";

import { inBackground } from "@/lib/background-work";
import { getArtist } from "@/lib/clients/musicbrainz";
import { getListenHistory } from "@/lib/listen-history";
import { mergeTagsAndGenres } from "@/lib/merge-tags-genres";
import { ownerUsername } from "@/lib/owner-name";

import { runAi } from "../index";
import type { AiJobContext, AiJobOutcome } from "../jobs";
import { readAiResult, writeAiResult } from "../results";
import {
  acceptDiscoveries,
  DISCOVERY_VERSION,
  discoveryPrompt,
  discoverySchema,
  longTimeArtists,
  newDiscoveries,
  storedDiscoverySchema,
  type StoredDiscovery,
} from "../usages-core";
import { aiTextLang } from "./site-lang";

/**
 * Usage 8: why the artists the owner discovered lately fit their taste,
 * in one call for the whole batch. Shown on the artist page
 * (`discoveryWhy`).
 */
const key = (mbid: string) => `discoveryWhy:${mbid}`;

export async function discoveryWhy(mbid: string): Promise<StoredDiscovery | null> {
  return readAiResult(key(mbid), storedDiscoverySchema);
}

export async function discoveryWhyJob({ maxCalls }: AiJobContext): Promise<AiJobOutcome> {
  if (maxCalls < 1) return { calls: 0 };
  const { listens } = await getListenHistory();
  const nowTs = Math.floor(Date.now() / 1000);
  const lang = aiTextLang();
  const fresh: Awaited<ReturnType<typeof newDiscoveries>> = [];
  for (const d of newDiscoveries(listens, nowTs)) {
    // Redone only when the site's language changed since.
    if ((await discoveryWhy(d.mbid))?.lang !== lang) fresh.push(d);
  }
  if (fresh.length === 0) return { calls: 0 };
  const windowStart = Math.min(...fresh.map((d) => d.firstTs));
  const known = longTimeArtists(listens, windowStart);
  const withTags = [];
  for (const d of fresh) {
    const artist = await inBackground(() => getArtist(d.mbid)).catch(() => null);
    withTags.push({ ...d, tags: artist ? mergeTagsAndGenres(artist.tags, artist.genres).map((t) => t.name) : [] });
  }
  const res = await runAi({
    usage: "discoveryWhy",
    promptVersion: DISCOVERY_VERSION,
    ...discoveryPrompt(withTags, known, ownerUsername(), lang),
    schema: discoverySchema,
  });
  if (res.status !== "ok") return { calls: 1, stopped: true };
  for (const [mbid, value] of acceptDiscoveries(res.value, fresh, known, Date.now(), lang)) {
    await writeAiResult(key(mbid), value);
  }
  return { calls: 1 };
}
