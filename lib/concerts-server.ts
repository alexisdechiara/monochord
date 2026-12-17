import "server-only";

import { inBackground } from "@/lib/background-work";
import { artistsToWarm } from "@/lib/cache-warmup-core";
import { getArtistEvents } from "@/lib/clients/musicbrainz";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { createJsonKv, type JsonKv } from "@/lib/json-kv";
import { getListenHistory } from "@/lib/listen-history";
import { getSetting, setSetting } from "@/lib/settings";
import { displayTimeZone } from "@/lib/display-timezone";
import {
  buildArtistIndex,
  concertSettingsSchema,
  mergeConcerts,
  parseMusicBrainzEvents,
  parseTicketmasterEvents,
  type Concert,
  type ConcertSettings,
} from "@/lib/concerts";

/**
 * Upcoming concerts of the owner's artists around their approximate
 * place: Ticketmaster Discovery (when `TICKETMASTER_API_KEY` is set:
 * every music event in the radius, matched against the owner's 300 most
 * played artists) plus MusicBrainz events of the 25 most played (sparse,
 * but keyless). Refreshed with the cache warm-up (every 6 hours) and
 * when the place changes; pages only read the stored list.
 */
const SETTING = "concerts";
const STORE_KEY = "v1:list";
const MATCH_ARTISTS = 300;
const MB_ARTISTS = 25;
const TM_PAGES = 3;
const STALE_MS = 12 * 60 * 60_000;

interface Stored {
  at: number;
  /** lat,lon,radius the list was computed for. */
  origin: string;
  concerts: Concert[];
}

const KEY = Symbol.for("monochord.concerts");
const g = globalThis as unknown as { [KEY]?: { kv: JsonKv | null; running: Promise<void> | null } };
const rt = (g[KEY] ??= { kv: null, running: null });
const kv = () => (rt.kv ??= createJsonKv("concerts.json"));

export function getConcertSettings(): ConcertSettings | null {
  return getSetting(SETTING, concertSettingsSchema.nullable(), null);
}

export function saveConcertSettings(value: ConcertSettings | null): boolean {
  const ok = setSetting(SETTING, value ?? undefined);
  void refreshConcerts();
  return ok;
}

export function hasTicketmasterKey(): boolean {
  return !!process.env.TICKETMASTER_API_KEY?.trim();
}

const originKey = (s: ConcertSettings) => `${s.lat},${s.lon},${s.radiusKm}`;

function today(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: displayTimeZone() }).format(new Date());
}

async function fetchTicketmaster(
  s: ConcertSettings,
  index: ReturnType<typeof buildArtistIndex>,
): Promise<Concert[]> {
  const key = process.env.TICKETMASTER_API_KEY?.trim();
  if (!key) return [];
  const out: Concert[] = [];
  const start = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  for (let page = 0; page < TM_PAGES; page++) {
    const params = new URLSearchParams({
      apikey: key,
      classificationName: "music",
      latlong: `${s.lat},${s.lon}`,
      radius: String(s.radiusKm),
      unit: "km",
      size: "200",
      sort: "date,asc",
      startDateTime: start,
      page: String(page),
    });
    const res = await fetchWithTimeout(
      `https://app.ticketmaster.com/discovery/v2/events.json?${params}`,
      { headers: { Accept: "application/json" } },
    );
    if (!res.ok) throw new Error(`Ticketmaster ${res.status}`);
    const json = (await res.json()) as { page?: { totalPages?: number } };
    out.push(...parseTicketmasterEvents(json, index, s));
    if ((json.page?.totalPages ?? 0) <= page + 1) break;
  }
  return out;
}

async function fetchMusicBrainz(
  s: ConcertSettings,
  artists: { mbid: string; name: string }[],
  day: string,
): Promise<Concert[]> {
  const out: Concert[] = [];
  for (const a of artists.slice(0, MB_ARTISTS)) {
    const json = await inBackground(() => getArtistEvents(a.mbid)).catch(() => null);
    if (json) out.push(...parseMusicBrainzEvents(json, a, s, s.radiusKm, day));
  }
  return out;
}

/** Recomputes the stored list. Concurrent calls share one run. */
export function refreshConcerts(): Promise<void> {
  if (rt.running) return rt.running;
  rt.running = (async () => {
    try {
      const s = getConcertSettings();
      if (!s) {
        await kv().set(STORE_KEY, JSON.stringify({ at: Date.now(), origin: "", concerts: [] } satisfies Stored));
        return;
      }
      const { listens } = await getListenHistory();
      const artists = artistsToWarm(listens, Math.floor(Date.now() / 1000), MATCH_ARTISTS);
      const index = buildArtistIndex(artists);
      const day = today();
      const [tm, mb] = await Promise.all([
        fetchTicketmaster(s, index).catch((e) => {
          console.warn("[concerts] Ticketmaster:", e instanceof Error ? e.message : e);
          return [] as Concert[];
        }),
        fetchMusicBrainz(s, artists, day),
      ]);
      const concerts = mergeConcerts([tm, mb], day);
      await kv().set(STORE_KEY, JSON.stringify({ at: Date.now(), origin: originKey(s), concerts } satisfies Stored));
      console.info(`[concerts] ${concerts.length} upcoming (${tm.length} Ticketmaster, ${mb.length} MusicBrainz)`);
    } catch (e) {
      console.warn("[concerts] refresh failed:", e instanceof Error ? e.message : e);
    } finally {
      rt.running = null;
    }
  })();
  return rt.running;
}

/**
 * The stored list for the current place. Never waits on an upstream: a
 * stale or missing list starts a refresh and returns what there is.
 */
export async function getConcerts(): Promise<{
  settings: ConcertSettings | null;
  concerts: Concert[];
  updatedAt: number | null;
  refreshing: boolean;
}> {
  const settings = getConcertSettings();
  if (!settings) return { settings, concerts: [], updatedAt: null, refreshing: false };
  let stored: Stored | null = null;
  try {
    const raw = await kv().get(STORE_KEY);
    stored = raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    stored = null;
  }
  const current = stored && stored.origin === originKey(settings) ? stored : null;
  const refreshing = !current || Date.now() - current.at > STALE_MS;
  if (refreshing) void refreshConcerts();
  const day = today();
  return {
    settings,
    concerts: (current?.concerts ?? []).filter((c) => c.date >= day),
    updatedAt: current?.at ?? null,
    refreshing: !current,
  };
}
