import Link from "next/link";
import { useTranslations } from "next-intl";
import { CoverArt } from "@/components/achordion/cover-art";
import { TrackActionsMenuSlot } from "@/components/achordion/track-actions-menu-slot";
import { Reveal } from "@/components/achordion/listens/reveal";
import { artistHref, recordingHref } from "@/lib/entity-links";
import type { LovedTrack } from "@/lib/loves";
import type { ForgottenLove } from "@/lib/loves-stats";

/** Two full rows on every width: 12 divides by 3, 4 and 6 columns. */
const FIRST = 12;

const trackHref = (t: LovedTrack) =>
  recordingHref({ mbid: t.recordingMbid, artist: t.artistName, title: t.trackName });

function Cover({ t, size, className }: { t: LovedTrack; size: number; className?: string }) {
  return (
    <CoverArt
      src={t.cover}
      alt=""
      size={size}
      rounded="md"
      className={className}
      fallbackArtist={t.artistName}
      fallbackAlbum={t.releaseName ?? undefined}
      fallbackTrack={t.releaseName ? undefined : t.trackName}
    />
  );
}

/** The owner's heart, above the link that covers the whole item. */
function OwnerHeart({ t }: { t: LovedTrack }) {
  return (
    <div className="relative z-10 shrink-0 empty:hidden">
      <TrackActionsMenuSlot
        track={{
          recordingMbid: t.recordingMbid,
          recordingMsid: t.recordingMsid,
          trackName: t.trackName,
          artistName: t.artistName,
          releaseMbid: t.releaseMbid,
        }}
      />
    </div>
  );
}

function CoverGrid({ loves, className = "" }: { loves: LovedTrack[]; className?: string }) {
  return (
    <ul className={`grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 lg:grid-cols-6 ${className}`}>
      {loves.map((t, i) => (
        <li key={`${t.recordingMbid ?? t.trackName}-${i}`} className="group relative min-w-0">
          <div className="overflow-hidden rounded-md">
            <Cover
              t={t}
              size={240}
              className="aspect-square h-auto w-full transition-transform duration-300 ease-(--ease-out-quart) group-hover:scale-[1.03]"
            />
          </div>
          <div className="mt-2 flex items-start gap-1">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                <Link href={trackHref(t)} prefetch={false} className="after:absolute after:inset-0 hover:underline">
                  {t.trackName}
                </Link>
              </p>
              <p className="text-muted-foreground truncate text-xs">
                <Link
                  href={artistHref({ mbid: t.artistMbid, name: t.artistName })}
                  prefetch={false}
                  className="hover:text-foreground relative z-10 pointer-coarse:py-1"
                >
                  {t.artistName}
                </Link>
              </p>
            </div>
            <OwnerHeart t={t} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** One year of loves as covers, the rest of the year on demand. */
export function LoveCovers({ year, loves }: { year: number; loves: LovedTrack[] }) {
  const t = useTranslations("Loves");
  const rest = loves.slice(FIRST);
  return (
    <section aria-label={String(year)}>
      <h3 className="text-lg leading-6 font-semibold">{year}</h3>
      <p className="text-muted-foreground mt-0.5 mb-4 text-sm">{t("yearCount", { count: loves.length })}</p>
      <CoverGrid loves={loves.slice(0, FIRST)} />
      {rest.length > 0 && (
        <Reveal more={t("seeOthers", { count: rest.length })} less={t("seeFewer")}>
          <CoverGrid loves={rest} className="mt-6" />
        </Reveal>
      )}
    </section>
  );
}

export function ForgottenLoves({ items }: { items: ForgottenLove<LovedTrack>[] }) {
  const t = useTranslations("Loves");
  return (
    <section aria-labelledby="forgotten-loves" className="bg-primary/8 rounded-xl p-4 sm:p-6">
      <h3 id="forgotten-loves" className="text-lg leading-6 font-semibold">
        {t("forgotten")}
      </h3>
      <p className="text-muted-foreground mt-0.5 text-sm">{t("forgottenHint")}</p>
      <ul className="mt-4 grid grid-cols-1 gap-x-8 gap-y-3 md:grid-cols-3">
        {items.map(({ love, months }, i) => (
          <li key={i} className="relative flex min-w-0 items-center gap-3 pointer-coarse:min-h-11">
            <Cover t={love} size={40} className="shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                <Link href={trackHref(love)} prefetch={false} className="after:absolute after:inset-0 hover:underline">
                  {love.trackName}
                </Link>
              </p>
              <p className="text-muted-foreground truncate text-xs">{love.artistName}</p>
            </div>
            <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
              {months < 24 ? t("months", { count: months }) : t("years", { count: Math.floor(months / 12) })}
            </span>
            <OwnerHeart t={love} />
          </li>
        ))}
      </ul>
    </section>
  );
}
