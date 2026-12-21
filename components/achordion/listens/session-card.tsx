import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { ListeningSession } from "@/lib/listens-query";
import { artistColor } from "@/lib/artist-color";
import { artistHref } from "@/lib/entity-links";
import { OverviewCard } from "@/components/achordion/overview/overview-card";

/**
 * The latest listening session: a strip of artist blocks (width ∝
 * tracks), its length, its main artist and the week's session count.
 */
export function SessionCard({
  session,
  isToday,
  weekCount,
  timeZone,
}: {
  session: ListeningSession;
  isToday: boolean;
  weekCount: number;
  timeZone: string;
}) {
  const t = useTranslations("Listens.session");
  const format = useFormatter();
  const time = (ts: number) =>
    format.dateTime(new Date(ts * 1000), { hour: "2-digit", minute: "2-digit", timeZone });
  const day = format.dateTime(new Date(session.start * 1000), {
    weekday: "long",
    ...(isToday ? {} : { day: "numeric", month: "long" }),
    timeZone,
  });
  const minutes = Math.max(1, Math.round((session.end - session.start) / 60));

  return (
    <OverviewCard
      id="session"
      title={isToday ? t("titleToday") : t("titleLast")}
      subtitle={t("subtitle", {
        day,
        start: time(session.start),
        end: time(session.end),
        tracks: session.trackCount,
        artists: session.artistCount,
      })}
    >
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div className="min-w-0">
          <p className="sr-only">
            {t("summary", {
              tracks: session.trackCount,
              start: time(session.start),
              end: time(session.end),
              artists: session.blocks
                .map((b) => t("blockLabel", { artist: b.artist, count: b.tracks.length }))
                .join(", "),
            })}
          </p>
          {/* With one artist the bar is a single full-width block that says
              nothing the "top artist" figure doesn't: show it from two. */}
          {session.artistCount > 1 && (
          <>
          <div className="flex h-9 w-full gap-0.5 overflow-hidden rounded-md" aria-hidden>
            {session.blocks.map((b, i) => (
              <div
                key={`${b.tracks[0].ts}-${i}`}
                className="min-w-1 first:rounded-l-md last:rounded-r-md"
                style={{
                  flexGrow: b.tracks.length,
                  flexBasis: 0,
                  background: artistColor({ mbid: b.artistMbid, name: b.artist }).bg,
                }}
              />
            ))}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs pointer-coarse:text-sm">
            {session.blocks.map((b, i) => (
              <li key={`${b.tracks[0].ts}-${i}`} className="flex min-w-0 items-center gap-1.5">
                <span
                  className="size-2.5 shrink-0 rounded-sm"
                  style={{ background: artistColor({ mbid: b.artistMbid, name: b.artist }).bg }}
                  aria-hidden
                />
                <Link
                  href={artistHref({ mbid: b.artistMbid, name: b.artist })}
                  prefetch={false}
                  className="max-w-[24ch] truncate hover:underline pointer-coarse:py-1"
                >
                  {b.artist}
                </Link>
                <span className="text-muted-foreground tabular-nums">
                  {t("tracks", { count: b.tracks.length })}
                </span>
              </li>
            ))}
          </ul>
          </>
          )}
        </div>

        <dl className="grid grid-cols-3 gap-4 lg:flex lg:gap-6">
          <div className="min-w-0">
            <dt className="sr-only">{t("durationLabel")}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{t("minutes", { count: minutes })}</dd>
            <dd className="text-muted-foreground text-xs">{t("durationLabel")}</dd>
          </div>
          <div className="min-w-0">
            <dt className="sr-only">{t("topLabel")}</dt>
            <dd className="truncate text-2xl font-semibold">
              <Link
                href={artistHref({ mbid: session.topArtist.mbid, name: session.topArtist.name })}
                prefetch={false}
                className="hover:underline"
              >
                {session.topArtist.name}
              </Link>
            </dd>
            <dd className="text-muted-foreground text-xs">
              {t("topShare", { count: session.topArtist.count, total: session.trackCount })}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="sr-only">{t("weekLabel")}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{format.number(weekCount)}</dd>
            <dd className="text-muted-foreground text-xs">{t("weekLabel")}</dd>
          </div>
        </dl>
      </div>
    </OverviewCard>
  );
}
