import "server-only";
import { z } from "zod";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { cachedLookup } from "@/lib/lookup-cache";
import { toAudioDbArtist, type AudioDbArtist } from "@/lib/audiodb";

/**
 * TheAudioDB client: artist logo, banner and biographies (French
 * included), looked up by MusicBrainz artist MBID.
 *
 * Key: `THEAUDIODB_API_KEY`, optional. Without it the public test key
 * ("123", 30 requests a minute) is used, which is plenty here: each
 * artist is asked once and kept 30 days on the volume (6 hours for a
 * miss). Failures are not cached and never reach the page.
 */
const ENDPOINT = "https://www.theaudiodb.com/api/v1/json";
const PUBLIC_KEY = "123";

const ResponseSchema = z.object({
  artists: z.array(z.record(z.string(), z.unknown())).nullable().optional(),
});

function apiKey(): string {
  const k = process.env.THEAUDIODB_API_KEY?.trim();
  return k && /^[A-Za-z0-9]+$/.test(k) ? k : PUBLIC_KEY;
}

async function fetchArtist(mbid: string): Promise<AudioDbArtist | null> {
  const url = `${ENDPOINT}/${apiKey()}/artist-mb.php?i=${encodeURIComponent(mbid)}`;
  const res = await fetchWithTimeout(url, { headers: { Accept: "application/json" } }, 6000);
  if (!res.ok) throw new Error(`TheAudioDB ${res.status}`);
  const parsed = ResponseSchema.safeParse(await res.json());
  if (!parsed.success) throw new Error("TheAudioDB: unexpected answer");
  const raw = parsed.data.artists?.[0];
  return raw ? toAudioDbArtist(raw) : null;
}

/** TheAudioDB's record for an artist, or null (none, or upstream down). */
export async function getAudioDbArtist(mbid: string): Promise<AudioDbArtist | null> {
  try {
    const json = await cachedLookup("theaudiodb.json", `v1:${mbid}`, async () => {
      const artist = await fetchArtist(mbid);
      return artist ? JSON.stringify(artist) : null;
    });
    return json ? (JSON.parse(json) as AudioDbArtist) : null;
  } catch (e) {
    console.warn("[theaudiodb]", mbid, e instanceof Error ? e.message : e);
    return null;
  }
}
