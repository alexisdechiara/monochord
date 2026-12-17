"use client";

import dynamic from "next/dynamic";
import type { CountryRow } from "@/lib/world-map";

/** Same ratio as the map, so nothing jumps when it arrives. */
function MapPlaceholder() {
  return (
    <div className="flex min-w-0 flex-col gap-2" aria-hidden>
      <div className="bg-muted/40 aspect-[960/422] w-full animate-pulse rounded-md motion-reduce:animate-none" />
      <div className="h-4" />
    </div>
  );
}

const WorldMapSvg = dynamic(() => import("./world-map-svg"), {
  ssr: false,
  loading: MapPlaceholder,
});

export function WorldMap({ rows }: { rows: CountryRow[] }) {
  return <WorldMapSvg rows={rows} />;
}
