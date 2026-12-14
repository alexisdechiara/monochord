import Link from "next/link";
import { Heart } from "lucide-react";
import { useTranslations } from "next-intl";
import { CoverArt } from "@/components/achordion/cover-art";
import { artistHref, recordingHref } from "@/lib/entity-links";
import type { LovedTrack } from "@/lib/loves";

/** Compact list of the newest loves: cover left, heart right. */
export function LatestLoves({ tracks }: { tracks: LovedTrack[] }) {
  const t = useTranslations("Overview");
  if (tracks.length === 0) {
    return <p className="text-muted-foreground py-8 text-center text-sm">{t("lovesEmpty")}</p>;
  }
  return (
    <ul className="divide-border/60 divide-y">
      {tracks.map((tr, i) => (
        <li key={`${tr.recordingMbid ?? tr.trackName}-${i}`} className="flex min-h-11 items-center gap-3 py-2">
          <CoverArt
            src={tr.cover}
            alt={tr.releaseName ?? tr.trackName}
            size={40}
            fallbackArtist={tr.artistName}
            fallbackAlbum={tr.releaseName ?? undefined}
            fallbackTrack={tr.releaseName ? undefined : tr.trackName}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">
              <Link
                href={recordingHref({ mbid: tr.recordingMbid, artist: tr.artistName, title: tr.trackName })}
                prefetch={false}
                className="hover:underline"
              >
                {tr.trackName}
              </Link>
            </p>
            <p className="text-muted-foreground truncate text-xs">
              <Link
                href={artistHref({ mbid: tr.artistMbid, name: tr.artistName })}
                prefetch={false}
                className="hover:text-foreground"
              >
                {tr.artistName}
              </Link>
            </p>
          </div>
          <Heart className="size-4 shrink-0 fill-rose-500 text-rose-500" aria-hidden />
        </li>
      ))}
    </ul>
  );
}
