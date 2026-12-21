import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { getArtistMapStat } from "@/lib/lb-stats";
import { hasStats } from "@/lib/stat-result";
import { countryName } from "@/lib/country-codes";
import { countryRows } from "@/lib/world-map";
import { StatState } from "@/components/achordion/stat-state";
import { OverviewCard } from "@/components/achordion/overview/overview-card";
import { WorldMap } from "@/components/achordion/overview/world-map";

const LISTED = 8;

/**
 * Where the owner's artists come from, all time, from ListenBrainz's
 * artist-map statistic (no MusicBrainz call here: ListenBrainz already
 * resolved each artist's country). A shaded map plus the top countries.
 */
export async function WorldMapCard({ name }: { name: string }) {
  const [result, t, format, locale] = await Promise.all([
    getArtistMapStat(name, "all_time"),
    getTranslations("Overview.map"),
    getFormatter(),
    getLocale(),
  ]);
  if (!hasStats(result)) return null;
  return (
    <OverviewCard id="world-map" title={t("title")} subtitle={t("subtitle")}>
      <StatState result={result}>
        {(entries) => {
          const rows = countryRows(entries);
          const total = rows.reduce((n, r) => n + r.artists, 0);
          const pct = (n: number) =>
            format.number(total > 0 ? n / total : 0, { style: "percent", maximumFractionDigits: 0 });
          return (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,15rem)] lg:gap-6">
              <WorldMap rows={rows} />
              <div className="flex min-w-0 flex-col gap-2">
                <ol className="divide-border/60 divide-y text-sm">
                  {rows.slice(0, LISTED).map((r, i) => (
                    <li key={r.country} className="flex min-w-0 items-center gap-2 py-1.5">
                      <span className="text-muted-foreground w-4 shrink-0 text-xs tabular-nums">{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate">{countryName(r.country, locale)}</span>
                      <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                        {t("artists", { count: r.artists })} · {pct(r.artists)}
                      </span>
                    </li>
                  ))}
                </ol>
                <p className="text-muted-foreground text-xs">
                  {t("total", { count: total, countries: rows.length })}
                </p>
              </div>
            </div>
          );
        }}
      </StatState>
    </OverviewCard>
  );
}
