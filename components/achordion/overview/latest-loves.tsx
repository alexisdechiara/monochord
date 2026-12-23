import Link from "next/link";
import { useTranslations } from "next-intl";
import { CoverArt } from "@/components/achordion/cover-art";
import { TrackActionsMenuSlot } from "@/components/achordion/track-actions-menu-slot";
import { artistHref, recordingHref } from "@/lib/entity-links";
import type { LovedTrack } from "@/lib/loves";

/** The newest loves. Rows are as tall as <ScrobbleRow>, the card beside them. */
export function LatestLoves({ tracks }: { tracks: LovedTrack[] }) {
  const t = useTranslations("Overview");
  if (tracks.length === 0) {
    return <p className="text-muted-foreground py-8 text-center text-sm">{t("lovesEmpty")}</p>;
  }
  return (
    <ul className="divide-border/60 divide-y">
      {tracks.map((tr, i) => (
        <li key={`${tr.recordingMbid ?? tr.trackName}-${i}`} className="flex items-center gap-3 py-3">
          <CoverArt
            src={tr.cover}
            alt={tr.releaseName ?? tr.trackName}
            size={44}
            rounded="md"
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
          <div className="-mr-1 shrink-0 empty:hidden">
            <TrackActionsMenuSlot
              track={{
                recordingMbid: tr.recordingMbid,
                recordingMsid: tr.recordingMsid,
                trackName: tr.trackName,
                artistName: tr.artistName,
                releaseMbid: tr.releaseMbid,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
