import Link from "next/link";
import { CoverArt } from "./cover-art";
import { caaReleaseUrl } from "@/lib/clients/coverart";
import { artistHref, recordingHref } from "@/lib/entity-links";
import { TrackActionsMenuSlot } from "./track-actions-menu-slot";
import { useFormatter, useTranslations } from "next-intl";

interface TrackEntry {
  track_name: string;
  recording_mbid?: string | null;
  artist_name: string;
  artist_mbids?: string[] | null;
  release_name?: string | null;
  release_mbid?: string | null;
  listen_count: number;
  caa_id?: number | string | null;
  caa_release_mbid?: string | null;
}

function coverFor(t: TrackEntry): string | null {
  if (t.caa_release_mbid && t.caa_id) {
    return `https://archive.org/download/mbid-${t.caa_release_mbid}/mbid-${t.caa_release_mbid}-${t.caa_id}_thumb250.jpg`;
  }
  if (t.release_mbid) return caaReleaseUrl(t.release_mbid, 250);
  return null;
}

export function TopTracksList({ tracks }: { tracks: TrackEntry[] }) {
  const tr = useTranslations("Stats");
  const format = useFormatter();
  if (tracks.length === 0) {
    return (
      <p className="text-muted-foreground py-8 text-center text-sm">
        {tr("noTopTracks")}
      </p>
    );
  }
  return (
    <ol className="border-border/60 divide-border/60 divide-y rounded-xl border px-4">
      {tracks.map((t, i) => {
        const artistMbid = t.artist_mbids?.[0];
        return (
          <li
            key={`${t.recording_mbid ?? t.track_name}-${i}`}
            className="group flex items-center gap-3 py-3"
          >
            <span className="text-muted-foreground w-5 shrink-0 text-right text-xs tabular-nums">
              {i + 1}
            </span>
            <CoverArt
              src={coverFor(t)}
              alt={t.release_name ?? t.track_name}
              size={40}
              fallbackArtist={t.artist_name}
              fallbackAlbum={t.release_name ?? undefined}
              fallbackTrack={t.release_name ? undefined : t.track_name}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                <Link
                  href={recordingHref({
                    mbid: t.recording_mbid,
                    artist: t.artist_name,
                    title: t.track_name,
                  })}
                  prefetch={false} className="hover:underline"
                >
                  {t.track_name}
                </Link>
              </p>
              <p className="text-muted-foreground truncate text-xs">
                <Link
                  href={artistHref({ mbid: artistMbid, name: t.artist_name })}
                  prefetch={false} className="hover:text-foreground"
                >
                  {t.artist_name}
                </Link>
              </p>
            </div>
            {/* Fixed-width count column so the link icon doesn't
                shift between rows when counts vary in digit length. */}
            <span className="text-muted-foreground shrink-0 tabular-nums text-right text-xs min-w-[7ch]">
              {format.number(t.listen_count)}
            </span>
            <TrackActionsMenuSlot
              track={{
                recordingMbid: t.recording_mbid ?? null,
                trackName: t.track_name,
                artistName: t.artist_name,
                releaseMbid: t.release_mbid ?? null,
              }}
            />
          </li>
        );
      })}
    </ol>
  );
}
