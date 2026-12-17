import type { ReactNode } from "react";
import Link from "next/link";
import { caaUrlFromListen } from "@/lib/clients/coverart";
import type { Listen } from "@/lib/clients/listenbrainz";
import { CoverArt } from "./cover-art";
import {
  artistHref,
  recordingHref,
  releaseGroupHref,
} from "@/lib/entity-links";
import { cn } from "@/lib/utils";
import { RelativeTime } from "./relative-time";
import { ListenClock } from "./listen-clock";

export function ScrobbleRow({
  listen,
  showRelative = true,
  clockTimeZone,
  trailing,
}: {
  listen: Listen;
  showRelative?: boolean;
  /** Show the hour (HH:MM in this zone) instead of "X ago". */
  clockTimeZone?: string;
  /**
   * Optional content rendered at the row's right edge, after the
   * relative timestamp. Used by `LiveScrobbleList` to slot in the
   * `<TrackActionsMenu>` ⋮ button for signed-in viewers without
   * making this row component aware of session state.
   */
  trailing?: ReactNode;
}) {
  const meta = listen.track_metadata;
  const recordingMbid =
    meta.mbid_mapping?.recording_mbid ?? meta.additional_info?.recording_mbid;
  const artistMbid =
    meta.mbid_mapping?.artist_mbids?.[0] ??
    meta.additional_info?.artist_mbids?.[0];
  // Album text always links at the release-group level (the canonical
  // "this is the album" entity), not at a specific release/edition.
  // LB sometimes ships release_group_mbid in additional_info — when
  // it does, link directly; otherwise hand the lookup route the
  // artist + title pair and let it resolve at click time.
  const releaseGroupMbid = meta.additional_info?.release_group_mbid;
  const cover = caaUrlFromListen(meta, 250);

  return (
    <li className="border-border/60 group hover:bg-muted/40 relative flex items-center gap-3 border-b py-3 last:border-b-0">
      <CoverArt
        src={cover}
        alt={meta.release_name ?? meta.track_name}
        size={44}
        rounded="md"
        fallbackArtist={meta.artist_name}
        fallbackAlbum={meta.release_name ?? undefined}
        fallbackTrack={meta.release_name ? undefined : meta.track_name}
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          <Link
            href={recordingHref({
              mbid: recordingMbid,
              artist: meta.artist_name,
              title: meta.track_name,
              // When LB's mapper gave no recording_mbid but the scrobble
              // carries an ISRC, link to the exact recording via the
              // ISRC resolver instead of the artist/title fuzzy search.
              isrc: meta.additional_info?.isrc,
            })}
            prefetch={false}
            // Stretched: the whole row opens the track; the artist and
            // album links sit above it.
            className="after:absolute after:inset-0 hover:underline"
          >
            {meta.track_name}
          </Link>
        </p>
        <p className="text-muted-foreground truncate text-xs">
          <Link
            href={artistHref({ mbid: artistMbid, name: meta.artist_name })}
            prefetch={false}
            className="hover:text-foreground relative z-10 pointer-coarse:inline-block pointer-coarse:px-1 pointer-coarse:py-1"
          >
            {meta.artist_name}
          </Link>
          {meta.release_name && (
            <>
              <span className={cn("mx-1.5 opacity-50")}>·</span>
              <Link
                href={releaseGroupHref({
                  mbid: releaseGroupMbid,
                  artist: meta.artist_name,
                  title: meta.release_name,
                })}
                prefetch={false}
                className="hover:text-foreground relative z-10 italic pointer-coarse:inline-block pointer-coarse:px-1 pointer-coarse:py-1"
              >
                {meta.release_name}
              </Link>
            </>
          )}
        </p>
      </div>
      {clockTimeZone ? (
        <ListenClock
          ts={listen.listened_at}
          timeZone={clockTimeZone}
          className="text-muted-foreground shrink-0 text-xs whitespace-nowrap tabular-nums"
        />
      ) : showRelative && (
        <RelativeTime
          value={listen.listened_at}
          asTime
          className="text-muted-foreground shrink-0 text-xs whitespace-nowrap tabular-nums"
        />
      )}
      {trailing && <div className="relative z-10 shrink-0">{trailing}</div>}
    </li>
  );
}
