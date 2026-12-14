import Link from "next/link";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import type { StatRange } from "@/lib/types/stat-range";
import { getArtistEvolutionStat, getArtistMapStat } from "@/lib/lb-stats";
import { artistRace, type FadingArtist } from "@/lib/stats-history";
import { artistColor } from "@/lib/artist-color";
import { artistHref } from "@/lib/entity-links";
import { countryName } from "@/lib/country-codes";
import { StatState } from "@/components/achordion/stat-state";
import { CardNotice } from "@/components/achordion/overview/overview-card";
import { RaceChart } from "./race-chart";

const EN_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const EN_MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

/** ListenBrainz names its time units in English: show them in the visitor's language. */
async function unitLabeler() {
  const format = await getFormatter();
  return (u: string) => {
    const k = u.toLowerCase();
    const day = EN_DAYS.indexOf(k);
    // 2024-01-01 was a Monday.
    if (day >= 0) return format.dateTime(new Date(Date.UTC(2024, 0, 1 + day)), { weekday: "short", timeZone: "UTC" });
    const month = EN_MONTHS.indexOf(k);
    if (month >= 0) return format.dateTime(new Date(Date.UTC(2024, month, 15)), { month: "short", timeZone: "UTC" });
    return u;
  };
}

export async function RaceSection({ name, range }: { name: string; range: StatRange }) {
  const [result, t, label] = await Promise.all([
    getArtistEvolutionStat(name, range),
    getTranslations("Stats.race"),
    unitLabeler(),
  ]);
  return (
    <StatState result={result}>
      {(entries) => {
        const race = artistRace(entries, 5);
        if (!race.leader || race.units.length < 2) return <CardNotice>{t("tooShort")}</CardNotice>;
        const series = race.series.map((s) => ({
          name: s.name,
          color: artistColor({ mbid: s.mbid, name: s.name }).bg,
          values: s.values,
        }));
        return (
          <figure className="min-w-0 space-y-3">
            <figcaption className="text-sm">
              {t.rich("leader", {
                gap: race.leader.gap,
                artist: () => (
                  <Link
                    href={artistHref({ mbid: race.leader!.mbid, name: race.leader!.name })}
                    prefetch={false}
                    className="font-semibold hover:underline"
                  >
                    {race.leader!.name}
                  </Link>
                ),
              })}
            </figcaption>
            <RaceChart units={race.units.map(label)} series={series} />
            <p className="sr-only">
              {race.series
                .map((s) => t("seriesSummary", { artist: s.name, count: s.values[s.values.length - 1] }))
                .join(" ; ")}
            </p>
          </figure>
        );
      }}
    </StatState>
  );
}

export async function FadingList({ artists, allTime }: { artists: FadingArtist[]; allTime: boolean }) {
  const [t, format] = await Promise.all([getTranslations("Stats.fading"), getFormatter()]);
  return (
    <div className="space-y-3">
      {allTime && <p className="text-muted-foreground text-xs">{t("allTimeNote")}</p>}
      {artists.length === 0 ? (
        <CardNotice>{t("none")}</CardNotice>
      ) : (
        <ol className="divide-border/60 divide-y">
          {artists.map((a) => (
            <li key={a.name} className="flex min-w-0 items-center gap-3 py-2.5">
              <span
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-xs font-semibold"
                style={{ background: artistColor(a).bg, color: artistColor(a).ink }}
                aria-hidden
              >
                {a.name.slice(0, 1).toUpperCase()}
              </span>
              <Link
                href={artistHref({ mbid: a.mbid, name: a.name })}
                prefetch={false}
                className="min-w-0 flex-1 truncate text-sm font-medium hover:underline"
              >
                {a.name}
              </Link>
              <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                {t("change", { before: format.number(a.before), after: format.number(a.after) })}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export async function OriginsSection({ name, range }: { name: string; range: StatRange }) {
  const [result, t, format, locale] = await Promise.all([
    getArtistMapStat(name, range),
    getTranslations("Stats.origins"),
    getFormatter(),
    getLocale(),
  ]);
  return (
    <StatState result={result}>
      {(rows) => {
        const sorted = [...rows].sort((a, b) => b.artist_count - a.artist_count);
        const top = sorted.slice(0, 12);
        const total = rows.reduce((n, r) => n + r.artist_count, 0);
        const max = Math.max(1, ...top.map((r) => r.artist_count));
        return (
          <div className="space-y-3">
            <ol className="space-y-2">
              {top.map((r) => (
                <li key={r.country} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
                  <span className="truncate">{countryName(r.country, locale)}</span>
                  <span className="bg-muted h-2 overflow-hidden rounded-full" aria-hidden>
                    <span
                      className="bg-chart-1 block h-full rounded-full"
                      style={{ width: `${(r.artist_count / max) * 100}%` }}
                    />
                  </span>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    {t("artists", { count: r.artist_count })}
                  </span>
                </li>
              ))}
            </ol>
            <p className="text-muted-foreground text-xs">
              {t("total", { count: total, countries: format.number(rows.length) })}
            </p>
          </div>
        );
      }}
    </StatState>
  );
}
