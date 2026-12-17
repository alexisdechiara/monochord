import Link from "next/link";
import { Check } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { getRecentReleases } from "@/lib/recent-releases";
import type { RecentRelease } from "@/lib/recent-releases-core";
import { caaReleaseGroupUrl } from "@/lib/clients/coverart";
import { artistHref, releaseGroupHref } from "@/lib/entity-links";
import { CoverArt } from "@/components/achordion/cover-art";
import { RelativeTime } from "@/components/achordion/relative-time";
import { CardNotice, OverviewCard } from "@/components/achordion/overview/overview-card";

const SHOWN = 12;

/**
 * New and upcoming releases by the artists the owner follows (Admin › Data). Reads
 * the list the background warm-up stored (lib/recent-releases.ts): no
 * MusicBrainz call here. `heard` marks the ones already in the history.
 * Tiles fit the block's width (container query), whatever width the
 * owner gave it in Admin › Layout.
 */
export async function RecentReleasesCard({ heard }: { heard: ReadonlySet<string> }) {
  const [stored, t, tType, format] = await Promise.all([
    getRecentReleases(),
    getTranslations("Overview.releases"),
    getTranslations("Entity.releaseType"),
    getFormatter(),
  ]);
  const date = (r: RecentRelease) =>
    format.dateTime(new Date(`${r.date.length === 7 ? `${r.date}-15` : r.date}T12:00:00Z`), {
      day: r.date.length === 7 ? undefined : "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  const releases = stored?.releases.slice(0, SHOWN) ?? [];

  return (
    <OverviewCard
      id="releases"
      title={t("title")}
      subtitle={t("subtitle")}
      footer={
        stored ? (
          <span suppressHydrationWarning>
            {t("footer", { count: stored.artistsChecked })} · <RelativeTime value={Math.floor(stored.computedAt / 1000)} />
          </span>
        ) : undefined
      }
    >
      {!stored ? (
        <CardNotice>{t("pending")}</CardNotice>
      ) : releases.length === 0 ? (
        <CardNotice>{t("none")}</CardNotice>
      ) : (
        <div className="@container">
          <ul className="grid grid-cols-2 gap-3 @md:grid-cols-3 @2xl:grid-cols-4 @4xl:grid-cols-6 sm:gap-4">
            {releases.map((r, i) => {
              const href = releaseGroupHref({ mbid: r.mbid, artist: r.artist, title: r.title });
              const listened = heard.has(r.mbid);
              return (
                // Six on a phone: twelve covers would be a very long scroll.
                <li key={r.mbid} className={i >= 6 ? "hidden min-w-0 @md:block" : "min-w-0"}>
                  <div className="group relative overflow-hidden rounded-md">
                    <Link href={href} prefetch={false} className="block" tabIndex={-1} aria-hidden>
                      <CoverArt
                        src={caaReleaseGroupUrl(r.mbid, 250)}
                        alt=""
                        size={240}
                        className="aspect-square h-auto w-full transition-opacity group-hover:opacity-90"
                        rounded="md"
                        fallbackArtist={r.artist}
                        fallbackAlbum={r.title}
                        fallbackMbid={r.mbid}
                      />
                    </Link>
                    <span
                      aria-hidden
                      className="bg-foreground/85 text-background pointer-events-none absolute top-2 left-2 inline-flex h-5 max-w-[calc(100%-1rem)] items-center truncate rounded-full px-2 text-[10px] font-semibold tracking-wide uppercase"
                    >
                      {r.upcoming ? t("upcoming") : tType.has(r.type) ? tType(r.type) : r.type}
                    </span>
                  </div>
                  <p className="mt-2 truncate text-sm font-medium">
                    <Link href={href} prefetch={false} className="hover:underline">
                      {r.title}
                    </Link>
                  </p>
                  <p className="truncate text-xs">
                    <Link
                      href={artistHref({ mbid: r.artistMbid, name: r.artist })}
                      prefetch={false}
                      className="text-muted-foreground hover:text-foreground inline-block hover:underline pointer-coarse:py-1"
                    >
                      {r.artist}
                    </Link>
                  </p>
                  <p className="text-muted-foreground/80 flex min-w-0 items-center gap-1 text-xs tabular-nums">
                    <span className="truncate">{date(r)}</span>
                    {listened && (
                      <span className="text-foreground inline-flex shrink-0 items-center gap-0.5">
                        <Check className="size-3" aria-hidden />
                        {t("heard")}
                      </span>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </OverviewCard>
  );
}
