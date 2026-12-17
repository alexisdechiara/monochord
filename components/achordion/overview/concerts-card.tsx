"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { ExternalLink, MapPin } from "lucide-react";

import { OverviewCard } from "./overview-card";
import { Skeleton } from "@/components/ui/skeleton";
import { artistHref } from "@/lib/entity-links";
import type { Concert } from "@/lib/concerts";

interface Payload {
  place: string | null;
  radiusKm: number;
  concerts: Concert[];
  updatedAt: number | null;
  refreshing: boolean;
}

/**
 * Upcoming concerts of the owner's artists near their approximate place
 * (lib/concerts-server.ts). A client island: /api/concerts answers 404 to
 * visitors unless the owner made the block public, and the block then
 * renders nothing.
 */
export function ConcertsCard() {
  const t = useTranslations("Overview.concerts");
  const format = useFormatter();
  const { data, isLoading, isError } = useQuery<Payload | null>({
    queryKey: ["concerts"],
    queryFn: async () => {
      const r = await fetch("/api/concerts", { credentials: "same-origin" });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`concerts ${r.status}`);
      return r.json();
    },
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  if (data === null || isError) return null;

  const title = data?.place ? t("titleNear", { place: data.place }) : t("title");
  return (
    <OverviewCard
      id="concerts"
      title={title}
      subtitle={data ? t("subtitle", { radius: data.radiusKm }) : undefined}
      footer={t("sources")}
    >
      {isLoading || !data ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-md" />
          ))}
        </div>
      ) : data.concerts.length === 0 ? (
        <p className="text-muted-foreground py-6 text-center text-sm">
          {data.refreshing ? t("loading") : t("empty", { radius: data.radiusKm })}
        </p>
      ) : (
        <ul className="divide-border/60 -my-2 divide-y">
          {data.concerts.map((c) => {
            const [y, m, d] = c.date.split("-").map(Number);
            const day = new Date(Date.UTC(y, m - 1, d, 12));
            const where = [c.venue, c.city].filter(Boolean).join(", ");
            return (
              <li key={c.id} className="flex min-w-0 items-center gap-3 py-2">
                <div className="bg-muted flex w-12 shrink-0 flex-col items-center rounded-md py-1 leading-tight">
                  <span className="text-muted-foreground text-[10px] uppercase">
                    {format.dateTime(day, { month: "short", timeZone: "UTC" })}
                  </span>
                  <span className="text-base font-semibold tabular-nums">{d}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <Link
                    href={artistHref({ mbid: c.artist.mbid, name: c.artist.name })}
                    prefetch={false}
                    className="block truncate text-sm font-medium hover:underline pointer-coarse:py-0.5"
                  >
                    {c.artist.name}
                  </Link>
                  <p className="text-muted-foreground flex min-w-0 items-center gap-1 text-xs">
                    {where && <MapPin className="size-3 shrink-0" aria-hidden />}
                    <span className="truncate">
                      {[
                        format.dateTime(day, { weekday: "short", timeZone: "UTC" }) + (c.time ? ` ${c.time}` : ""),
                        where,
                        c.distanceKm !== null ? t("distance", { km: c.distanceKm }) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </p>
                </div>
                {c.url && (
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={c.source === "ticketmaster" ? t("tickets", { artist: c.artist.name }) : t("details", { artist: c.artist.name })}
                    className="text-muted-foreground hover:text-foreground inline-flex size-8 shrink-0 items-center justify-center rounded-md pointer-coarse:size-11"
                  >
                    <ExternalLink className="size-4" aria-hidden />
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </OverviewCard>
  );
}
