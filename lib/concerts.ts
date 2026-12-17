/**
 * Upcoming concerts near the owner: pure parsing, matching and
 * distance maths (no server-only; tested in lib/concerts.test.ts).
 * Fetching lives in lib/concerts-server.ts.
 */
import { z } from "zod";
import { foldText } from "./artist-search.ts";

/** The owner's approximate place, kept in the `concerts` setting. */
export const concertSettingsSchema = z.object({
  /** Rounded to 0.1° (about 10 km): never a precise position. */
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  label: z.string().trim().max(120).default(""),
  radiusKm: z.number().int().min(10).max(500).default(100),
  /** Show the block to visitors too (it reveals the approximate city). */
  public: z.boolean().default(false),
});
export type ConcertSettings = z.output<typeof concertSettingsSchema>;

export const RADIUS_CHOICES = [25, 50, 100, 200, 300] as const;

/** Rounds a coordinate to one decimal (about 10 km). */
export function roundCoord(v: number): number {
  return Math.round(v * 10) / 10;
}

/** Great-circle distance in km. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface Concert {
  /** Source-prefixed id ("tm:…", "mb:…"). */
  id: string;
  source: "ticketmaster" | "musicbrainz";
  artist: { mbid: string; name: string };
  title: string;
  /** Local date, YYYY-MM-DD. */
  date: string;
  /** Local time HH:MM, when known. */
  time: string | null;
  venue: string | null;
  city: string | null;
  distanceKm: number | null;
  url: string | null;
}

/** The owner's artists, most played first, for matching. */
export interface ArtistIndex {
  byMbid: Map<string, { name: string; rank: number }>;
  byName: Map<string, string>;
}

export function buildArtistIndex(artists: readonly { mbid: string; name: string }[]): ArtistIndex {
  const byMbid = new Map<string, { name: string; rank: number }>();
  const byName = new Map<string, string>();
  artists.forEach((a, rank) => {
    if (byMbid.has(a.mbid)) return;
    byMbid.set(a.mbid, { name: a.name, rank });
    const key = foldText(a.name);
    if (key && !byName.has(key)) byName.set(key, a.mbid);
  });
  return { byMbid, byName };
}

function httpsUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

const num = (v: unknown) => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Concerts from a Ticketmaster Discovery `events.json` page whose
 * performers are among the owner's artists (by MusicBrainz id when
 * Ticketmaster links one, else by exact folded name).
 */
export function parseTicketmasterEvents(
  json: unknown,
  index: ArtistIndex,
  origin: { lat: number; lon: number },
): Concert[] {
  const events = (json as { _embedded?: { events?: unknown[] } })?._embedded?.events;
  if (!Array.isArray(events)) return [];
  const out: Concert[] = [];
  for (const raw of events) {
    const e = raw as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const date = e?.dates?.start?.localDate;
    if (typeof e?.id !== "string" || typeof date !== "string" || !DATE_RE.test(date)) continue;
    const attractions: any[] = Array.isArray(e?._embedded?.attractions) ? e._embedded.attractions : []; // eslint-disable-line @typescript-eslint/no-explicit-any
    let match: { mbid: string; name: string } | null = null;
    for (const a of attractions) {
      const links: any[] = Array.isArray(a?.externalLinks?.musicbrainz) ? a.externalLinks.musicbrainz : []; // eslint-disable-line @typescript-eslint/no-explicit-any
      for (const l of links) {
        const known = typeof l?.id === "string" ? index.byMbid.get(l.id) : undefined;
        if (known) match = { mbid: l.id, name: known.name };
      }
      if (!match && typeof a?.name === "string") {
        const mbid = index.byName.get(foldText(a.name));
        if (mbid) match = { mbid, name: index.byMbid.get(mbid)!.name };
      }
      if (match) break;
    }
    if (!match) continue;
    const venue = e?._embedded?.venues?.[0];
    const lat = num(venue?.location?.latitude);
    const lon = num(venue?.location?.longitude);
    const time = typeof e?.dates?.start?.localTime === "string" ? e.dates.start.localTime.slice(0, 5) : null;
    out.push({
      id: `tm:${e.id}`,
      source: "ticketmaster",
      artist: match,
      title: typeof e.name === "string" ? e.name : match.name,
      date,
      time: time && /^\d{2}:\d{2}$/.test(time) ? time : null,
      venue: typeof venue?.name === "string" ? venue.name : null,
      city: typeof venue?.city?.name === "string" ? venue.city.name : null,
      distanceKm: lat !== null && lon !== null ? Math.round(distanceKm(origin, { lat, lon })) : null,
      url: httpsUrl(e.url),
    });
  }
  return out;
}

/**
 * Upcoming concerts of one artist from a MusicBrainz event browse
 * (`/event?artist=…&inc=place-rels+area-rels`), kept when the place has
 * coordinates within `radiusKm`, or names a city when it doesn't.
 */
export function parseMusicBrainzEvents(
  json: unknown,
  artist: { mbid: string; name: string },
  origin: { lat: number; lon: number },
  radiusKm: number,
  today: string,
): Concert[] {
  const events = (json as { events?: unknown[] })?.events;
  if (!Array.isArray(events)) return [];
  const out: Concert[] = [];
  for (const raw of events) {
    const e = raw as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const date = e?.["life-span"]?.begin;
    if (typeof e?.id !== "string" || typeof date !== "string" || !DATE_RE.test(date) || date < today) continue;
    if (e.cancelled === true) continue;
    if (e.type && e.type !== "Concert" && e.type !== "Festival") continue;
    const rels: any[] = Array.isArray(e.relations) ? e.relations : []; // eslint-disable-line @typescript-eslint/no-explicit-any
    const place = rels.find((r) => r?.place)?.place;
    const lat = num(place?.coordinates?.latitude);
    const lon = num(place?.coordinates?.longitude);
    if (lat === null || lon === null) continue;
    const d = distanceKm(origin, { lat, lon });
    if (d > radiusKm) continue;
    const time = typeof e.time === "string" && /^\d{2}:\d{2}/.test(e.time) ? e.time.slice(0, 5) : null;
    out.push({
      id: `mb:${e.id}`,
      source: "musicbrainz",
      artist,
      title: typeof e.name === "string" && e.name ? e.name : artist.name,
      date,
      time,
      venue: typeof place?.name === "string" ? place.name : null,
      city: typeof place?.area?.name === "string" ? place.area.name : null,
      distanceKm: Math.round(d),
      url: `https://musicbrainz.org/event/${e.id}`,
    });
  }
  return out;
}

/**
 * Merges sources: one concert per artist and day (Ticketmaster first,
 * it carries a ticket link), from `today` on, soonest first.
 */
export function mergeConcerts(lists: Concert[][], today: string, limit = 40): Concert[] {
  const seen = new Set<string>();
  const all = lists
    .flat()
    .filter((c) => c.date >= today)
    .sort((a, b) =>
      a.date === b.date
        ? (a.source === b.source ? 0 : a.source === "ticketmaster" ? -1 : 1)
        : a.date < b.date ? -1 : 1,
    );
  const out: Concert[] = [];
  for (const c of all) {
    const key = `${c.artist.mbid}:${c.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
    if (out.length >= limit) break;
  }
  return out;
}
