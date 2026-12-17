"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { PlayingNowListen } from "@/lib/clients/listenbrainz";
import { artistHref, recordingHref } from "@/lib/entity-links";
import { artistColor } from "@/lib/artist-color";
import { cn } from "@/lib/utils";
import { RelativeTime } from "./relative-time";
import { usePlayingNow } from "./use-playing-now";

/** The newest listen in the history, for the "last listen" state. */
export interface LastListen {
  ts: number;
  track: string;
  artist: string;
  recordingMbid: string | null;
  artistMbid: string | null;
}

interface Shown {
  track: string;
  artist: string;
  recordingMbid: string | null;
  artistMbid: string | null;
  /** null while it's playing. */
  ts: number | null;
}

function fromPlaying(l: PlayingNowListen): Shown {
  const m = l.track_metadata;
  return {
    track: m.track_name,
    artist: m.artist_name,
    recordingMbid: m.mbid_mapping?.recording_mbid ?? m.additional_info?.recording_mbid ?? null,
    artistMbid: m.mbid_mapping?.artist_mbids?.[0] ?? m.additional_info?.artist_mbids?.[0] ?? null,
    ts: null,
  };
}

/**
 * Profile-header "turntable": a record that spins while the owner is
 * listening, with the track underneath; otherwise the last listen (or
 * nothing), with the record at rest. The label takes the artist's
 * colour. Polls through `usePlayingNow`.
 */
export function NowPlayingDisc({
  username,
  initialListen,
  lastListen,
  className,
}: {
  username: string;
  initialListen: PlayingNowListen | null;
  lastListen: LastListen | null;
  className?: string;
}) {
  const t = useTranslations("NowPlaying");
  const { listen, unavailable, ended } = usePlayingNow(username, initialListen);

  const playing = listen ? fromPlaying(listen) : null;
  // A track that just stopped is newer than the server's last listen
  // (the history lags a few minutes), so it wins.
  let last: Shown | null = lastListen ? { ...lastListen } : null;
  if (ended && (!last || ended.at > (last.ts ?? 0))) {
    last = { ...fromPlaying(ended.listen), ts: ended.at };
  }

  const shown = playing ?? last;
  const live = !!playing;
  const idle = !live;
  // Only say "unavailable" when there is no last listen to show instead.
  const showUnavailable = unavailable && !shown;
  const label = shown
    ? artistColor({ mbid: shown.artistMbid, name: shown.artist }).bg
    : undefined;

  return (
    <div
      className={cn(
        "border-border/60 bg-card/40 flex w-full min-w-0 items-center gap-3 rounded-xl border p-2.5 sm:w-80 sm:p-3",
        className,
      )}
      aria-live="polite"
    >
      <div
        aria-hidden
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-full sm:size-14 transition-opacity duration-300 motion-reduce:transition-none",
          "bg-[repeating-radial-gradient(circle,#111_0_2px,#1b1b1d_2px_4px)]",
          live && "animate-[spin_3.6s_linear_infinite] motion-reduce:animate-none",
          idle && "opacity-60",
        )}
      >
        <span
          className={cn("grid size-[22px] place-items-center rounded-full", !label && "bg-muted-foreground")}
          style={label ? { backgroundColor: label } : undefined}
        >
          <i className="block size-1 rounded-full bg-[#111]" />
        </span>
      </div>
      <div className="min-w-0 flex-1">
        {showUnavailable ? (
          <>
            <p className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
              {t("playback")}
            </p>
            <p className="text-muted-foreground mt-0.5 truncate text-sm font-medium">
              {t("unavailable")}
            </p>
          </>
        ) : shown ? (
          <>
            <p className="text-muted-foreground flex items-center gap-1.5 text-[11px] font-medium tracking-wide uppercase">
              {live && (
                <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-emerald-500" aria-hidden />
              )}
              {live ? t("live") : t("last")}
            </p>
            <Link
              href={recordingHref({ mbid: shown.recordingMbid, artist: shown.artist, title: shown.track })}
              prefetch={false}
              className="mt-0.5 block truncate text-sm font-medium underline-offset-4 hover:underline"
            >
              {shown.track}
            </Link>
            <p className="text-muted-foreground truncate text-xs" suppressHydrationWarning>
              <Link
                href={artistHref({ mbid: shown.artistMbid, name: shown.artist })}
                prefetch={false}
                className="hover:text-foreground underline-offset-4 hover:underline"
              >
                {shown.artist}
              </Link>
              {!live && shown.ts !== null && (
                <>
                  {" · "}
                  <RelativeTime value={shown.ts} />
                </>
              )}
            </p>
          </>
        ) : (
          <p className="text-muted-foreground text-sm font-medium">{t("none")}</p>
        )}
      </div>
    </div>
  );
}
