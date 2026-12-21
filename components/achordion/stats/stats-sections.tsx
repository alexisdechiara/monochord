import Link from "next/link";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import type { StatRange } from "@/lib/types/stat-range";
import { getArtistMapStat } from "@/lib/lb-stats";
import { Dumbbell } from "@/components/ui/dumbbell";
import type { FadingArtist } from "@/lib/stats-history";
import type { HistoryRace, Newcomer } from "@/lib/stats-period";
import { CachedArtistAvatar } from "@/components/achordion/cached-artist-avatar";
import { distinctArtistColors } from "@/lib/artist-color";
import { artistHref } from "@/lib/entity-links";
import { countryName } from "@/lib/country-codes";
import { StatState } from "@/components/achordion/stat-state";
import { CardNotice } from "@/components/achordion/overview/overview-card";
import { RaceChart } from "../lazy-charts";

/** "En tête : X, avec N écoutes d'avance", shown on the right of the race card's title. */
export async function RaceLeader({ race }: { race: HistoryRace }) {
  const t = await getTranslations("Stats.race");
  const leader = race.leader;
  if (!leader || race.buckets.length < 2) return null;
  return (
    <p className="max-w-xs text-sm sm:text-right">
      {t.rich("leader", {
        gap: leader.gap,
        artist: () => (
          <Link
            href={artistHref({ mbid: leader.mbid, name: leader.name })}
            prefetch={false}
            className="font-semibold hover:underline"
          >
            {leader.name}
          </Link>
        ),
      })}
    </p>
  );
}

export async function RaceSection({ race, units }: { race: HistoryRace; units: string[] }) {
  const t = await getTranslations("Stats.race");
  if (!race.leader || race.buckets.length < 2) return <CardNotice>{t("tooShort")}</CardNotice>;
  const colors = distinctArtistColors(race.series);
  const series = race.series.map((s, i) => ({
    name: s.name,
    color: colors[i].bg,
    values: s.values,
  }));
  return (
    <figure className="min-w-0">
      <RaceChart units={units} series={series} />
      <figcaption className="sr-only">
        {race.series
          .map((s) => t("seriesSummary", { artist: s.name, count: s.values[s.values.length - 1] }))
          .join(" ; ")}
      </figcaption>
    </figure>
  );
}

function ArtistRow({
  name,
  mbid,
  trailing,
  visual,
}: {
  name: string;
  mbid: string | null;
  trailing: string;
  /** Optional small picture before the number (a dumbbell). */
  visual?: React.ReactNode;
}) {
  return (
    <li className="flex min-w-0 items-center gap-3 py-2.5 pointer-coarse:py-3">
      <CachedArtistAvatar mbid={mbid} name={name} className="size-8 shrink-0" width={64} />
      <Link
        href={artistHref({ mbid, name })}
        prefetch={false}
        className="min-w-0 flex-1 truncate text-sm font-medium hover:underline"
      >
        {name}
      </Link>
      {visual ? <span className="shrink-0 max-sm:hidden">{visual}</span> : null}
      <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{trailing}</span>
    </li>
  );
}

/**
 * "Délaissés" and "Nouveaux venus". With no listens over the whole
 * previous window there is nothing to compare: say so instead of
 * claiming nobody faded.
 */
export async function FadingList({
  artists,
  fresh,
  hasPrevious,
}: {
  artists: FadingArtist[];
  fresh: Newcomer[];
  hasPrevious: boolean;
}) {
  const [t, format] = await Promise.all([getTranslations("Stats.fading"), getFormatter()]);
  const fadingMax = Math.max(1, ...artists.map((a) => a.before));
  return (
    <div className="space-y-4">
      {!hasPrevious ? (
        <CardNotice>{t("noPrevious")}</CardNotice>
      ) : artists.length === 0 ? (
        <CardNotice>{t("none")}</CardNotice>
      ) : (
        <ol className="divide-border/60 divide-y">
          {artists.map((a) => (
            <ArtistRow
              key={a.name}
              name={a.name}
              mbid={a.mbid}
              visual={<Dumbbell before={a.before} after={a.after} max={fadingMax} />}
              trailing={t("change", { before: format.number(a.before), after: format.number(a.after) })}
            />
          ))}
        </ol>
      )}
      {fresh.length > 0 && (
        <div>
          <h4 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
            {t("newcomers")}
          </h4>
          <ol className="divide-border/60 divide-y">
            {fresh.map((a) => (
              <ArtistRow
                key={a.name}
                name={a.name}
                mbid={a.mbid}
                trailing={t("plays", { count: a.count })}
              />
            ))}
          </ol>
        </div>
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
                      className="animate-grow-x bg-chart-1 block h-full rounded-full"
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
