"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { concertSettingsSchema, roundCoord, type ConcertSettings } from "@/lib/concerts";
import { saveConcertSettings } from "@/lib/concerts-server";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { requireOwner } from "@/lib/owner";

export type ConcertsResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { value: T }))
  | { ok: false; error: "notOwner" | "badPlace" | "saveFailed" | "geocodeFailed" };

export interface PlaceChoice {
  label: string;
  lat: number;
  lon: number;
}

const GeocodeSchema = z.object({
  results: z
    .array(
      z
        .object({
          name: z.string(),
          latitude: z.number(),
          longitude: z.number(),
          country: z.string().optional(),
          admin1: z.string().optional(),
        })
        .passthrough(),
    )
    .optional(),
});

/**
 * Towns matching what the owner typed (Open-Meteo geocoding, keyless).
 * Only the town name leaves the server; coordinates come back rounded.
 */
export async function searchPlacesAction(
  query: string,
  lang: string,
): Promise<ConcertsResult<PlaceChoice[]>> {
  const owner = await requireOwner();
  if (!owner.ok) return { ok: false, error: "notOwner" };
  const q = String(query ?? "").trim().slice(0, 80);
  if (q.length < 2) return { ok: true, value: [] };
  const params = new URLSearchParams({
    name: q,
    count: "6",
    language: /^[a-z]{2}$/.test(lang) ? lang : "en",
    format: "json",
  });
  try {
    const res = await fetchWithTimeout(`https://geocoding-api.open-meteo.com/v1/search?${params}`, {}, 6000);
    if (!res.ok) return { ok: false, error: "geocodeFailed" };
    const parsed = GeocodeSchema.safeParse(await res.json());
    if (!parsed.success) return { ok: false, error: "geocodeFailed" };
    const seen = new Set<string>();
    const value: PlaceChoice[] = [];
    for (const r of parsed.data.results ?? []) {
      const label = [r.name, r.admin1, r.country].filter(Boolean).join(", ");
      if (seen.has(label)) continue;
      seen.add(label);
      value.push({ label, lat: roundCoord(r.latitude), lon: roundCoord(r.longitude) });
    }
    return { ok: true, value };
  } catch {
    return { ok: false, error: "geocodeFailed" };
  }
}

/** Saves (or with null, removes) the owner's approximate place. */
export async function saveConcertSettingsAction(
  input: unknown,
): Promise<ConcertsResult> {
  const owner = await requireOwner();
  if (!owner.ok) return { ok: false, error: "notOwner" };
  let value: ConcertSettings | null = null;
  if (input !== null) {
    const parsed = concertSettingsSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "badPlace" };
    // Never keep more than ~10 km of precision, whatever the browser sent.
    value = { ...parsed.data, lat: roundCoord(parsed.data.lat), lon: roundCoord(parsed.data.lon) };
  }
  if (!saveConcertSettings(value)) return { ok: false, error: "saveFailed" };
  revalidatePath("/");
  return { ok: true };
}
