import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import {
  albumOwnerStats,
  albumTrackCounts,
  fullAlbumListens,
  otherAlbumsOf,
  type AlbumIdentity,
  type AlbumTrack,
} from "@/lib/album-owner-stats";
import { caaReleaseGroupUrl, caaReleaseUrl } from "@/lib/clients/coverart";
import type { ReleaseDetail } from "@/lib/clients/musicbrainz";
import { displayTimeZone } from "@/lib/display-timezone";
import { recordingHref, releaseGroupHref } from "@/lib/entity-links";
import { nameParams } from "@/lib/i18n/elision";
import { nowSeconds } from "@/lib/listen-aggregate";
import { getListenHistory } from "@/lib/listen-history";
import { ownerUsername } from "@/lib/owner-name";
import { MetricValue } from "@/components/ui/metric-value";
import { CoverArt } from "./cover-art";
import { HistoryStatusNote } from "./history-status";
import { ListenBars, OwnerKpi } from "./owner-stats-parts";
import { RelativeTime } from "./relative-time";

/** Every track of a release, discs one after the other. */
function tracksOf(release: ReleaseDetail | null): AlbumTrack[] {
  return (release?.media ?? []).flatMap((m) =>
    (m.tracks ?? []).map((t) => ({
      mbid: t.recording?.id ?? null,
      title: t.title,
      lengthMs: t.length ?? t.recording?.length ?? null,
    })),
  );
}

/**
 * "You and <album>" on the album page, from the cached history only:
 * listens and rank, times heard start to finish, first listen, share of
 * the artist's listens, then a bar per year (per month while the album
 * is new to the owner).
 */
export async function AlbumOwnerStats({
  album,
  release,
}: {
  album: AlbumIdentity;
  /** The edition whose track list the page shows. */
  release: Promise<ReleaseDetail | null>;
}) {
  const [{ listens, status }, t, tArtist, format] = await Promise.all([
    getListenHistory(),
    getTranslations("AlbumMine"),
    getTranslations("ArtistMine"),
    getFormatter(),
  ]);
  const owner = ownerUsername();
  const timeZone = displayTimeZone();
  const stats = albumOwnerStats(listens, album, nowSeconds(), timeZone);
  const title = (
    <h2 id="mine-title" className="text-sm font-semibold tracking-wide uppercase">
      {t("title", { album: album.title, owner })}
    </h2>
  );

  if (!stats) {
    // Only say "never listened" when the whole history is known.
    if (status.state !== "ready") return null;
    return (
      <section aria-labelledby="mine-title" className="mb-8 space-y-2">
        {title}
        <p className="text-muted-foreground text-sm">{t("never", { owner, album: album.title })}</p>
      </section>
    );
  }

  const full = fullAlbumListens(listens, album, tracksOf(await release));
  const monthLabel = (y: number, m: number, style: "short" | "long") =>
    format.dateTime(new Date(Date.UTC(y, m - 1, 15)), { month: style, year: "numeric", timeZone: "UTC" });
  const perYear = stats.years.length > 1;
  const bars = perYear
    ? stats.years.map((y) => ({ key: String(y.year), count: y.count, short: String(y.year), long: String(y.year) }))
    : stats.months.map((m) => ({
        key: `${m.year}-${m.month}`,
        count: m.count,
        short: monthLabel(m.year, m.month, "short"),
        long: monthLabel(m.year, m.month, "long"),
      }));
  const summary = format.list(bars.map((b) => `${b.long} (${format.number(b.count)})`), { type: "unit" });
  const ongoing = perYear ? t("ongoingYear") : tArtist("ongoing");

  return (
    <section aria-labelledby="mine-title" className="border-border/60 mb-10 rounded-xl border p-4 sm:p-5">
      {title}
      <p className="text-muted-foreground mt-0.5 text-xs">{tArtist("subtitle", nameParams("owner", owner))}</p>

      <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
        <dl className="mt-4 grid grid-cols-2 gap-3">
          <OwnerKpi
            label={t("listens")}
            value={<MetricValue value={stats.count} />}
            hint={
              <>
                {t("rank", { rank: stats.rank })} · {t.rich("last", { time: () => <RelativeTime value={stats.lastTs} /> })}
              </>
            }
          />
          {full && (
            <OwnerKpi
              label={t("full")}
              value={t("fullValue", { count: full.count })}
              hint={full.lastTs !== null && t.rich("fullLast", { time: () => <RelativeTime value={full.lastTs!} /> })}
            />
          )}
          <OwnerKpi
            label={t("since")}
            value={format.dateTime(new Date(stats.firstTs * 1000), { month: "short", year: "numeric", timeZone })}
            hint={t.rich("sinceTrack", {
              name: stats.firstTrack.name,
              track: (name) => (
                <Link
                  href={recordingHref({ mbid: stats.firstTrack.mbid, artist: album.artist.name, title: stats.firstTrack.name })}
                  prefetch={false}
                  className="hover:text-foreground underline-offset-4 hover:underline"
                >
                  {name}
                </Link>
              ),
            })}
          />
          {stats.artistShare !== null && (
            <OwnerKpi
              label={t("share", nameParams("artist", album.artist.name))}
              value={format.number(stats.artistShare, { style: "percent", maximumFractionDigits: 0 })}
            />
          )}
        </dl>

        <div className="mt-5 flex min-w-0 flex-col justify-end lg:mt-4">
          <p className="text-muted-foreground mb-2 text-xs">{perYear ? t("yearsTitle") : tArtist("monthsTitle")}</p>
          <ListenBars
            bars={bars.map((b, i) => ({
              key: b.key,
              count: b.count,
              title: `${b.short} · ${format.number(b.count)}${i === bars.length - 1 ? ` · ${ongoing}` : ""}`,
            }))}
            className="h-16 lg:h-32"
            color="var(--chart-1)"
            summary={perYear ? t("yearsSummary", { values: summary }) : tArtist("monthsSummary", { values: summary })}
            from={bars[0].short}
            to={bars[bars.length - 1].short}
          />
        </div>
      </div>

      {status.state !== "ready" && <HistoryStatusNote status={status} className="mt-4" />}
    </section>
  );
}

/**
 * The owner's listens of each track, keyed by recording MBID; null when
 * they never played the album.
 */
export async function ownerTrackCounts(
  album: AlbumIdentity,
  release: ReleaseDetail,
): Promise<Map<string, number> | null> {
  const { listens } = await getListenHistory();
  const tracks = tracksOf(release);
  const counts = albumTrackCounts(listens, album, tracks);
  if (counts.every((c) => c === 0)) return null;
  return new Map(tracks.flatMap((t, i) => (t.mbid ? [[t.mbid, counts[i]] as const] : [])));
}

/** "Also by <artist>": their other albums the owner has played. */
export async function OtherAlbums({ album }: { album: AlbumIdentity }) {
  const [{ listens }, t, tArtist] = await Promise.all([
    getListenHistory(),
    getTranslations("AlbumMine"),
    getTranslations("ArtistMine"),
  ]);
  const albums = otherAlbumsOf(listens, album);
  if (albums.length === 0) return null;
  return (
    <div>
      <h2 className="text-muted-foreground mb-3 text-xs tracking-wide uppercase">
        {t("otherAlbums", nameParams("artist", album.artist.name))}
      </h2>
      <ul className="space-y-3">
        {albums.map((a) => (
          <li key={a.mbid ?? a.title} className="group relative flex min-w-0 items-center gap-3">
            <CoverArt
              src={a.mbid ? caaReleaseGroupUrl(a.mbid, 250) : a.releaseMbid ? caaReleaseUrl(a.releaseMbid, 250) : null}
              alt=""
              size={48}
              className="size-12"
              fallbackArtist={album.artist.name}
              fallbackAlbum={a.title}
              fallbackMbid={a.mbid}
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">
                <Link
                  href={releaseGroupHref({ mbid: a.mbid, artist: album.artist.name, title: a.title })}
                  prefetch={false}
                  className="underline-offset-4 group-hover:underline after:absolute after:inset-0"
                >
                  {a.title}
                </Link>
              </p>
              <p className="text-muted-foreground text-xs tabular-nums">{tArtist("plays", { count: a.count })}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
