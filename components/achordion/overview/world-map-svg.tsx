"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { COUNTRY_PATHS, WORLD_MAP_HEIGHT, WORLD_MAP_WIDTH } from "@/lib/world-map-data";
import { mapLevel, type CountryRow } from "@/lib/world-map";
import { countryName } from "@/lib/country-codes";
import { cn } from "@/lib/utils";

/** Literal class names so Tailwind sees them. */
export const LEVEL_FILL = [
  "fill-muted",
  "fill-chart-1/25",
  "fill-chart-1/45",
  "fill-chart-1/70",
  "fill-chart-1",
] as const;

/**
 * The map itself. Loaded on the client only (the outlines are a 27 kB
 * chunk the browser caches once, instead of riding along in every
 * page's HTML). Pointing at or tapping a country names it underneath;
 * the list next to the map carries the same numbers for screen readers.
 */
export default function WorldMapSvg({ rows }: { rows: CountryRow[] }) {
  const t = useTranslations("Overview.map");
  const locale = useLocale();
  const [active, setActive] = useState<string | null>(null);
  const by = new Map(rows.map((r) => [r.country, r]));
  const max = rows[0]?.artists ?? 0;
  const current = active ? by.get(active) : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <svg
        viewBox={`0 0 ${WORLD_MAP_WIDTH} ${WORLD_MAP_HEIGHT}`}
        className="h-auto w-full"
        aria-hidden
        onPointerLeave={() => setActive(null)}
      >
        {Object.entries(COUNTRY_PATHS).map(([code, d]) => {
          const row = by.get(code);
          return (
            <path
              key={code}
              d={d}
              className={cn(
                "stroke-card transition-[fill-opacity] duration-150 [stroke-width:0.6]",
                LEVEL_FILL[mapLevel(row?.artists ?? 0, max)],
                active === code && "fill-chart-1 [fill-opacity:0.9]",
              )}
              onPointerEnter={() => setActive(code)}
              onClick={() => setActive(code)}
            />
          );
        })}
      </svg>
      <p className="text-muted-foreground min-h-4 text-xs leading-4" aria-hidden>
        {active
          ? `${countryName(active, locale)} · ${current ? t("artists", { count: current.artists }) : t("noArtist")}`
          : t("hint")}
      </p>
    </div>
  );
}
