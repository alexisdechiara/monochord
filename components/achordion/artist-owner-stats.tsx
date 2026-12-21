import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { getListenHistory } from "@/lib/listen-history";
import { getArtistListeners, getTopRecordingsForArtist } from "@/lib/clients/listenbrainz";
import { withLookupDeadline } from "@/lib/clients/musicbrainz";
import { artistOwnerStats, worldComparison } from "@/lib/artist-owner-stats";
import { nowSeconds } from "@/lib/listen-aggregate";
import { displayTimeZone } from "@/lib/display-timezone";
import { ownerUsername } from "@/lib/owner-name";
import { artistChartColor } from "@/lib/appearance";
import { getAppearance } from "@/lib/appearance-server";
import { ownArtistColor } from "@/lib/artist-color";
import { artistHref, recordingHref } from "@/lib/entity-links";
import { isOnArtistMap } from "@/lib/artist-graph";
import { getGlobalLayout } from "@/lib/page-layout-server";
import { discoveryWhy } from "@/lib/ai/usages/discovery-why";
import { discoveryReason, type RelatedArtist } from "@/lib/discovery-reason";
import { Sparkles, Waypoints } from "lucide-react";
import { HistoryStatusNote } from "./history-status";
import { RelativeTime } from "./relative-time";
import { nameParams } from "@/lib/i18n/elision";
import { relativeDelta } from "@/lib/data-viz";
import { DeltaBadge } from "@/components/ui/delta-badge";
import { MetricValue } from "@/components/ui/metric-value";

/**
 * "You and <artist>" on the artist page: the owner's listens of this
 * artist from the cached history (count, rank among their artists,
 * share, first / last listen, 12 months, favourite tracks), then how
 * that compares with the rest of the world (ListenBrainz artist stats:
 * the owner's rank among its top listeners, their share of its
 * worldwide listens, and where their favourite track ranks worldwide).
 *
 * The world figures are optional: each one is left out when
 * ListenBrainz doesn't answer in time or has no data.
 */
export async function ArtistOwnerStats({
  mbid,
  name,
  related = [],
}: {
  mbid: string;
  name: string;
  /** Artists MusicBrainz relates to this one, for the discovery reason without AI. */
  related?: RelatedArtist[];
}) {
  const [{ listens, status }, t, format] = await Promise.all([
    getListenHistory(),
    getTranslations("ArtistMine"),
    getFormatter(),
  ]);
  const owner = ownerUsername();
  const stats = artistOwnerStats(listens, { mbid, name }, nowSeconds(), displayTimeZone());

  if (!stats) {
    // Only say "never listened" when the whole history is known.
    if (status.state !== "ready") return null;
    return (
      <section aria-labelledby="mine-title">
        <h2 id="mine-title" className="mb-2 text-sm font-semibold tracking-wide uppercase">
          {t("title", { artist: name })}
        </h2>
        <p className="text-muted-foreground text-sm">{t("never", { owner, artist: name })}</p>
      </section>
    );
  }

  const [world, worldTop, why, onMap] = await Promise.all([
    withLookupDeadline(getArtistListeners(mbid), 4000).catch(() => null),
    withLookupDeadline(getTopRecordingsForArtist(mbid), 4000).catch(() => []),
    discoveryWhy(mbid).catch(() => null),
    // No link to a page the owner took out of the menu.
    getGlobalLayout().hiddenTabs.includes("relations") ? false : isOnArtistMap(mbid),
  ]);
  // A recent discovery: the AI sentence when the usage wrote one, else the
  // related artists (MusicBrainz) the owner already knew, worked out here.
  const reason = discoveryReason(listens, mbid, nowSeconds(), related);
  const relatedLinks = why
    ? why.related.map((r) => ({ key: r, href: artistHref({ name: r }), name: r }))
    : (reason?.related ?? []).map((r) => ({ key: r.mbid, href: artistHref(r), name: r.name }));
  const { listenerRank, worldShare } = worldComparison(owner, stats.count, world);
  const favourite = stats.tracks[0];
  const favouriteWorldRank =
    favourite?.mbid && worldTop.length > 0
      ? worldTop.findIndex((r) => r.recording_mbid === favourite.mbid) + 1
      : null;

  const pct = (v: number) =>
    format.number(v, { style: "percent", maximumFractionDigits: v < 0.01 ? 2 : 1 });
  const monthLabel = (y: number, m: number, style: "short" | "long") =>
    format.dateTime(new Date(Date.UTC(y, m - 1, 15)), { month: style, year: "numeric", timeZone: "UTC" });
  const first = new Date(stats.firstTs * 1000);
  // Trend on the listens tile: the last three complete months against the
  // three before (the current month isn't over, so it's left out).
  const sum = (from: number, to: number) => stats.months.slice(from, to).reduce((a, m) => a + m.count, 0);
  const trend = relativeDelta(sum(8, 11), sum(5, 8));
  const max = Math.max(1, ...stats.months.map((m) => m.count));
  // Adaptive mode: the artist's own colour when known, else the primary.
  const color = artistChartColor(getAppearance().adaptive, ownArtistColor(mbid)?.bg);
  const monthsSummary = t("monthsSummary", {
    values: format.list(
      stats.months.map((m) => `${monthLabel(m.year, m.month, "long")} (${format.number(m.count)})`),
      { type: "unit" },
    ),
  });

  return (
    <section aria-labelledby="mine-title" className="border-border/60 mb-2 rounded-xl border p-4 sm:p-5">
      <div className="flex flex-col items-start gap-x-4 gap-y-1 sm:flex-row sm:justify-between">
        <div className="min-w-0">
          <h2 id="mine-title" className="text-sm font-semibold tracking-wide uppercase">
            {t("title", { artist: name })}
          </h2>
          <p className="text-muted-foreground mt-0.5 text-xs">{t("subtitle", nameParams("owner", owner))}</p>
        </div>
        {onMap && (
          <Link
            href={`/relations?artist=${mbid}`}
            prefetch={false}
            className="text-primary inline-flex shrink-0 items-center gap-1.5 text-xs font-medium underline-offset-4 hover:underline pointer-coarse:py-2.5 pointer-coarse:text-sm"
          >
            <Waypoints className="size-3.5" aria-hidden />
            {t("onMap")}
          </Link>
        )}
      </div>

      {(why || (reason && relatedLinks.length > 0)) && (
        <div className="bg-primary/10 mt-4 rounded-lg p-3 text-sm">
          <p className="text-primary mb-1 flex items-center gap-1.5 text-xs font-medium">
            {why && <Sparkles className="size-3.5" aria-hidden />}
            {t("discoveryTitle")}
          </p>
          {why && (
            <p lang={why.lang} className="leading-6">
              {why.text}
            </p>
          )}
          {relatedLinks.length > 0 && (
            <p className={why ? "text-muted-foreground mt-1 text-xs" : "leading-6"}>
              {t.rich(why ? "discoveryRelated" : "discoveryRelatedPlain", {
                owner,
                artists: () =>
                  format.list(
                    relatedLinks.map((r) => (
                      <Link
                        key={r.key}
                        href={r.href}
                        prefetch={false}
                        className="text-foreground inline-block underline-offset-4 hover:underline pointer-coarse:py-1"
                      >
                        {r.name}
                      </Link>
                    )),
                    { type: "conjunction" },
                  ),
              })}
            </p>
          )}
          {why && <p className="text-muted-foreground mt-1 text-xs">{t("aiNote")}</p>}
        </div>
      )}

      <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
      <div className="min-w-0">
      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 2xl:grid-cols-4">
        <Kpi
          label={t("listens")}
          value={<MetricValue value={stats.count} />}
          hint={
            trend !== null && (
              <span className="mt-1 inline-flex flex-wrap items-center gap-1">
                <DeltaBadge delta={trend} tone="primary" />
                <span>{t("trendHint")}</span>
              </span>
            )
          }
        />
        <Kpi label={t("rank")} value={t("rankValue", { rank: stats.rank })} />
        <Kpi label={t("share")} value={pct(stats.share)} />
        <Kpi
          label={t("since")}
          value={format.dateTime(first, { month: "short", year: "numeric", timeZone: displayTimeZone() })}
          hint={
            <span suppressHydrationWarning>
              {t.rich("last", { time: () => <RelativeTime value={stats.lastTs} /> })}
            </span>
          }
        />
      </dl>

      <div className="mt-5">
        <p className="text-muted-foreground mb-2 text-xs">{t("monthsTitle")}</p>
        <div role="img" aria-label={monthsSummary} className="flex h-16 items-end gap-1">
          {stats.months.map((m, i) => {
            // The current month isn't over: drawn lighter with a dashed edge.
            const ongoing = i === stats.months.length - 1;
            return (
            <div key={`${m.year}-${m.month}`} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${monthLabel(m.year, m.month, "short")} · ${format.number(m.count)}${ongoing ? ` · ${t("ongoing")}` : ""}`}>
              <div
                className={ongoing && m.count ? "w-full rounded-sm border border-dashed" : "w-full rounded-sm"}
                style={{
                  height: m.count ? `${Math.max(6, (m.count / max) * 100)}%` : "2px",
                  backgroundColor: m.count ? (ongoing ? `color-mix(in oklab, ${color} 35%, transparent)` : color) : "var(--border)",
                  borderColor: ongoing && m.count ? color : undefined,
                }}
              />
            </div>
            );
          })}
        </div>
        <div className="text-muted-foreground mt-1 flex justify-between text-xs">
          <span>{monthLabel(stats.months[0].year, stats.months[0].month, "short")}</span>
          <span>{monthLabel(stats.months[11].year, stats.months[11].month, "short")}</span>
        </div>
      </div>

      </div>
      <div className="min-w-0">
      {stats.tracks.length > 0 && (
        <div className="mt-5 lg:mt-4">
          <p className="text-muted-foreground mb-1 text-xs">{t("tracksTitle")}</p>
          <ol className="divide-border/60 divide-y">
            {stats.tracks.map((tr, i) => (
              <li key={`${tr.mbid ?? tr.name}-${i}`} className="flex min-w-0 items-center gap-3 py-1.5 text-sm">
                <span className="text-muted-foreground w-4 shrink-0 text-right text-xs tabular-nums">{i + 1}</span>
                <Link
                  href={recordingHref({ mbid: tr.mbid, artist: name, title: tr.name })}
                  prefetch={false}
                  className="min-w-0 flex-1 truncate underline-offset-4 hover:underline"
                >
                  {tr.name}
                </Link>
                <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                  {t("plays", { count: tr.count })}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {(listenerRank !== null || worldShare !== null || favouriteWorldRank !== null) && (
        <div className="border-border/60 mt-5 border-t pt-4">
          <p className="text-muted-foreground mb-1.5 text-xs">{t("worldTitle")}</p>
          <ul className="space-y-1 text-sm">
            {listenerRank !== null && <li>{t("worldRank", { rank: listenerRank })}</li>}
            {worldShare !== null && <li>{t("worldShare", { share: pct(worldShare) })}</li>}
            {favourite && favouriteWorldRank !== null && (
              <li>
                {favouriteWorldRank > 0
                  ? t("favouriteRank", { track: favourite.name, rank: favouriteWorldRank })
                  : t("favouriteOutside", { track: favourite.name, size: worldTop.length })}
              </li>
            )}
          </ul>
        </div>
      )}

      </div>
      </div>

      {status.state !== "ready" && <HistoryStatusNote status={status} className="mt-4" />}
    </section>
  );
}

function Kpi({ label, value, hint }: { label: string; value: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="bg-muted/40 min-w-0 rounded-lg p-3">
      <dt className="text-muted-foreground text-xs leading-snug text-pretty">{label}</dt>
      <dd className="mt-0.5 text-lg leading-tight font-semibold whitespace-nowrap tabular-nums">{value}</dd>
      {hint && <dd className="text-muted-foreground text-xs leading-snug text-pretty">{hint}</dd>}
    </div>
  );
}
