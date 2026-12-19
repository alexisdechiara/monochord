import { getFormatter, getTranslations } from "next-intl/server";
import { Heart, Search } from "lucide-react";
import { MonochordMark } from "./wordmark-mark";

/*
 * A drawn-in-HTML picture of the overview page, so the hero stays sharp
 * at every size and in both colour schemes. The numbers are invented.
 */

const WEEKS = 40;

/** Deterministic "listening" level 0-4 for a calendar cell. */
function level(i: number): number {
  const x = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
  const r = x - Math.floor(x);
  const weekend = i % 7 >= 5 ? 0.12 : 0;
  const v = r + weekend;
  if (v < 0.22) return 0;
  if (v < 0.48) return 1;
  if (v < 0.72) return 2;
  if (v < 0.9) return 3;
  return 4;
}

const LEVEL_CLASS = [
  "bg-muted",
  "bg-primary/25",
  "bg-primary/45",
  "bg-primary/70",
  "bg-primary",
];

const TOP_ARTISTS = [
  { name: "Massive Attack", count: 182, color: "bg-chart-1" },
  { name: "Björk", count: 154, color: "bg-chart-2" },
  { name: "Portishead", count: 131, color: "bg-chart-3" },
  { name: "Radiohead", count: 117, color: "bg-chart-4" },
  { name: "Air", count: 96, color: "bg-chart-5" },
];

export async function AppMock() {
  const t = await getTranslations("Mock");
  const format = await getFormatter();
  const kpis = [
    { label: t("kpis.listens"), value: format.number(14_382) },
    { label: t("kpis.artists"), value: format.number(1_127) },
    { label: t("kpis.hours"), value: format.number(812) },
    { label: t("kpis.streak"), value: format.number(46) },
  ];
  const max = TOP_ARTISTS[0].count;

  return (
    <div className="border-border bg-background overflow-hidden rounded-2xl border shadow-[0_30px_80px_-30px_oklch(0.5659_0.1885_292.5/0.45)]">
      {/* Browser chrome */}
      <div className="border-border bg-muted/60 flex items-center gap-3 border-b px-4 py-2.5">
        <div className="flex gap-1.5" aria-hidden>
          <span className="size-2.5 rounded-full bg-[#ff5f57]" />
          <span className="size-2.5 rounded-full bg-[#febc2e]" />
          <span className="size-2.5 rounded-full bg-[#28c840]" />
        </div>
        <div className="bg-background text-muted-foreground mx-auto w-full max-w-xs truncate rounded-md px-3 py-1 text-center text-xs">
          music.example.com
        </div>
        <span className="w-10" aria-hidden />
      </div>

      {/* App header */}
      <div className="border-border flex items-center gap-3 border-b px-4 py-3 sm:px-6">
        <MonochordMark className="h-4" />
        <span className="text-muted-foreground hidden text-xs sm:inline">alex</span>
        <div className="border-border text-muted-foreground ml-auto flex items-center gap-2 rounded-md border px-2.5 py-1 text-xs">
          <Search className="size-3.5" aria-hidden />
          <span className="hidden sm:inline">Artist…</span>
          <kbd className="bg-muted hidden rounded px-1 font-mono text-[10px] sm:inline">⌘K</kbd>
        </div>
      </div>

      <div className="space-y-5 p-4 sm:p-6">
        {/* Profile line + tabs */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="text-muted-foreground text-[11px] tracking-wide uppercase">{t("since")}</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">alex</p>
          </div>
          <div className="flex gap-1 overflow-hidden text-xs sm:text-sm">
            {(["overview", "listens", "stats", "loves"] as const).map((tab, i) => (
              <span
                key={tab}
                className={
                  i === 0
                    ? "bg-foreground text-background rounded-full px-3 py-1.5 font-medium whitespace-nowrap"
                    : `text-muted-foreground px-3 py-1.5 whitespace-nowrap ${i === 3 ? "hidden sm:inline" : ""}`
                }
              >
                {t(`tabs.${tab}`)}
              </span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
          <div className="min-w-0 space-y-4">
            {/* KPIs */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {kpis.map((kpi) => (
                <div key={kpi.label} className="border-border rounded-xl border p-3">
                  <p className="text-xl font-semibold tracking-tight tabular-nums sm:text-2xl">{kpi.value}</p>
                  <p className="text-muted-foreground mt-0.5 truncate text-[11px]">{kpi.label}</p>
                </div>
              ))}
            </div>

            {/* Calendar */}
            <div className="border-border rounded-xl border p-3 sm:p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <p className="text-sm font-medium">{t("calendar")}</p>
                <div className="text-muted-foreground flex items-center gap-1 text-[10px]">
                  {t("less")}
                  {LEVEL_CLASS.map((c) => (
                    <span key={c} className={`size-2.5 rounded-[3px] ${c}`} />
                  ))}
                  {t("more")}
                </div>
              </div>
              <div className="grid auto-cols-fr grid-flow-col grid-rows-7 gap-[3px] overflow-hidden" aria-hidden>
                {Array.from({ length: WEEKS * 7 }, (_, i) => (
                  <span
                    key={i}
                    className={`aspect-square w-full min-w-2 rounded-[3px] ${LEVEL_CLASS[level(i)]} ${
                      i < (WEEKS - 18) * 7 ? "hidden sm:block" : ""
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="min-w-0 space-y-4">
            {/* Now playing */}
            <div className="border-border flex items-center gap-4 rounded-xl border p-3">
              <div className="vinyl animate-spin-slow size-14 shrink-0 rounded-full" aria-hidden />
              <div className="min-w-0">
                <p className="text-primary flex items-center gap-1.5 text-[11px] font-medium tracking-wide uppercase">
                  <span className="bg-primary size-1.5 animate-pulse rounded-full" />
                  {t("playing")}
                </p>
                <p className="truncate text-sm font-medium">Teardrop</p>
                <p className="text-muted-foreground truncate text-xs">Massive Attack · Mezzanine</p>
              </div>
              <Heart className="text-primary fill-primary ml-auto size-4 shrink-0" aria-hidden />
            </div>

            {/* Top artists */}
            <div className="border-border rounded-xl border p-3 sm:p-4">
              <p className="mb-3 text-sm font-medium">{t("topArtists")}</p>
              <ol className="space-y-2.5">
                {TOP_ARTISTS.map((artist) => (
                  <li key={artist.name} className="min-w-0">
                    <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                      <span className="truncate font-medium">{artist.name}</span>
                      <span className="text-muted-foreground shrink-0 tabular-nums">
                        {t("listensCount", { count: artist.count })}
                      </span>
                    </div>
                    <div className="bg-muted h-1.5 overflow-hidden rounded-full">
                      <div
                        className={`h-full rounded-full ${artist.color}`}
                        style={{ width: `${(artist.count / max) * 100}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
