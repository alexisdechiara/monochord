import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { caaUrlFromListen } from "@/lib/clients/coverart";
import { displayTimeZone } from "@/lib/display-timezone";
import { artistHref, recordingHref } from "@/lib/entity-links";
import { nameParams } from "@/lib/i18n/elision";
import { nowSeconds } from "@/lib/listen-aggregate";
import { getListenHistory } from "@/lib/listen-history";
import { storedToListen } from "@/lib/listens-query";
import { ownerUsername } from "@/lib/owner-name";
import { trackOwnerStats, type TrackIdentity } from "@/lib/track-owner-stats";
import { MetricValue } from "@/components/ui/metric-value";
import { CoverArt } from "./cover-art";
import { HistoryStatusNote } from "./history-status";
import { ListenBars, OwnerKpi } from "./owner-stats-parts";
import { RelativeTime } from "./relative-time";

/**
 * "You and this track" on the track page, from the cached history only:
 * listens and rank, the day it was played most, first listen, the last
 * 12 months, what the owner plays right after it, and the latest listens.
 */
export async function TrackOwnerStats({ track }: { track: TrackIdentity }) {
  const [{ listens, status }, t, tArtist, format] = await Promise.all([
    getListenHistory(),
    getTranslations("TrackMine"),
    getTranslations("ArtistMine"),
    getFormatter(),
  ]);
  const owner = ownerUsername();
  const timeZone = displayTimeZone();
  const stats = trackOwnerStats(listens, track, nowSeconds(), timeZone);
  const title = (
    <h2 id="mine-title" className="text-sm font-semibold tracking-wide uppercase">
      {t("title", { owner })}
    </h2>
  );

  if (!stats) {
    // Only say "never listened" when the whole history is known.
    if (status.state !== "ready") return null;
    return (
      <section aria-labelledby="mine-title" className="mt-2 space-y-2">
        {title}
        <p className="text-muted-foreground text-sm">{t("never", { owner, track: track.title })}</p>
      </section>
    );
  }

  const monthLabel = (m: { year: number; month: number }, style: "short" | "long") =>
    format.dateTime(new Date(Date.UTC(m.year, m.month - 1, 15)), { month: style, year: "numeric", timeZone: "UTC" });
  const date = (ts: number) =>
    format.dateTime(new Date(ts * 1000), { day: "numeric", month: "short", year: "numeric", timeZone });

  return (
    <>
      <section aria-labelledby="mine-title" className="border-border/60 rounded-xl border p-4 sm:p-5">
        {title}
        <p className="text-muted-foreground mt-0.5 text-xs">{tArtist("subtitle", nameParams("owner", owner))}</p>
        <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
            <OwnerKpi label={t("listens")} value={<MetricValue value={stats.count} />} hint={t("rank", { rank: stats.rank })} />
            {stats.biggestDay.count > 1 && (
              <OwnerKpi
                label={t("sameDay")}
                value={t("sameDayValue", { count: stats.biggestDay.count })}
                hint={t("sameDayOn", { date: date(stats.biggestDay.ts) })}
              />
            )}
            <OwnerKpi
              label={t("since")}
              value={format.dateTime(new Date(stats.firstTs * 1000), { month: "short", year: "numeric", timeZone })}
              hint={t.rich("last", { time: () => <RelativeTime value={stats.lastTs} /> })}
            />
          </dl>
          <div className="mt-5 flex min-w-0 flex-col justify-end lg:mt-4">
            <p className="text-muted-foreground mb-2 text-xs">{tArtist("monthsTitle")}</p>
            <ListenBars
              bars={stats.months.map((m, i) => ({
                key: `${m.year}-${m.month}`,
                count: m.count,
                title: `${monthLabel(m, "short")} · ${format.number(m.count)}${i === 11 ? ` · ${tArtist("ongoing")}` : ""}`,
              }))}
              color="var(--chart-1)"
              summary={tArtist("monthsSummary", {
                values: format.list(
                  stats.months.map((m) => `${monthLabel(m, "long")} (${format.number(m.count)})`),
                  { type: "unit" },
                ),
              })}
              from={monthLabel(stats.months[0], "short")}
              to={monthLabel(stats.months[11], "short")}
            />
          </div>
        </div>
        {status.state !== "ready" && <HistoryStatusNote status={status} className="mt-4" />}
      </section>

      <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-2">
        {stats.next.length > 0 && (
          <section aria-labelledby="next-title" className="min-w-0">
            <h2 id="next-title" className="text-sm font-semibold tracking-wide uppercase">
              {t("nextTitle")}
            </h2>
            <p className="text-muted-foreground mt-1 mb-3 text-xs">{t("nextHint", { track: track.title })}</p>
            <ol className="space-y-3">
              {stats.next.map(({ listen: l, count }) => (
                <li key={l.msid ?? l.ts} className="flex min-w-0 items-center gap-3">
                  <CoverArt
                    src={caaUrlFromListen(storedToListen(l).track_metadata, 250)}
                    alt=""
                    size={40}
                    className="size-10"
                    fallbackArtist={l.artist}
                    fallbackAlbum={l.release}
                    fallbackTrack={l.track}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      <Link
                        href={recordingHref({ mbid: l.recordingMbid, artist: l.artist, title: l.track })}
                        prefetch={false}
                        className="underline-offset-4 hover:underline"
                      >
                        {l.track}
                      </Link>
                    </p>
                    <p className="text-muted-foreground truncate text-xs">
                      <Link
                        href={artistHref({ mbid: l.artistMbids[0], name: l.artist })}
                        prefetch={false}
                        className="hover:text-foreground underline-offset-4 hover:underline"
                      >
                        {l.artist}
                      </Link>
                    </p>
                  </div>
                  <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{t("times", { count })}</span>
                </li>
              ))}
            </ol>
          </section>
        )}
        <section aria-labelledby="latest-title" className="min-w-0">
          <h2 id="latest-title" className="mb-3 text-sm font-semibold tracking-wide uppercase">
            {t("latestTitle")}
          </h2>
          <ol className="divide-border/60 border-border/60 divide-y border-y">
            {stats.latest.map((l) => (
              <li key={l.ts} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
                <time dateTime={new Date(l.ts * 1000).toISOString()} className="tabular-nums">
                  {format.dateTime(new Date(l.ts * 1000), {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone,
                  })}
                </time>
                <span className="text-muted-foreground shrink-0 text-xs">{t(`part.${l.part}`)}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
