"use client";

import { useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Heart, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { CoverArt } from "@/components/achordion/cover-art";
import { ListenEditForm } from "@/components/achordion/listen-edit-form";
import { useLoveToggle } from "@/components/achordion/love-button";
import { RelativeTime } from "@/components/achordion/relative-time";
import { artistColor } from "@/lib/artist-color";
import { caaUrlFromListen } from "@/lib/clients/coverart";
import { artistHref, recordingHref, releaseGroupHref } from "@/lib/entity-links";
import { nameParams } from "@/lib/i18n/elision";
import { listenMsid } from "@/lib/listen-ref";
import { playNumber } from "@/lib/now-hero";
import { cn } from "@/lib/utils";
import { trackOf, useNow } from "./now-provider";

const linkClass = "underline-offset-4 hover:underline pointer-coarse:py-1";
const buttonClass =
  "inline-flex h-9 items-center gap-2 rounded-md bg-white/15 px-3 text-sm font-medium transition-colors outline-none hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50 pointer-coarse:h-11";

function LoveAction({ mbid, track }: { mbid: string | null; track: string }) {
  const t = useTranslations("Actions");
  const { loved, toggle } = useLoveToggle(mbid);
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={!mbid}
      aria-pressed={mbid ? loved : undefined}
      aria-label={mbid ? t("loveButton", { track }) : t("noMbid")}
      title={mbid ? undefined : t("noMbid")}
      className={buttonClass}
    >
      <Heart className="size-4" fill={loved ? "currentColor" : "none"} aria-hidden />
      {t("love")}
    </button>
  );
}

/** "This is your 42nd play of this track. X is your artist of the year." */
function Fact({
  nth,
  artist,
  username,
  className,
}: {
  nth: number | null;
  /** The track's artist, when they are the most played one over 12 months. */
  artist: string | null;
  username: string;
  className?: string;
}) {
  const t = useTranslations("Overview.now");
  if (nth === null && !artist) return null;
  return (
    <p className={cn("mt-4 max-w-prose text-sm leading-6 text-pretty text-white/80", className)}>
      {nth !== null && t("plays", { nth, ...nameParams("name", username) })}
      {nth !== null && artist && " "}
      {artist && t("topArtist", { artist })}
    </p>
  );
}

/**
 * The overview's first block: what the owner is playing, or played last, on
 * the artist's colour. `topArtist` is their most played one over 12 months.
 */
export function NowHero({ topArtist }: { topArtist: { name: string; mbid: string | null } | null }) {
  const tNow = useTranslations("NowPlaying");
  const tActions = useTranslations("Actions");
  const { username, shown, facts, onEdited } = useNow();
  const { data: session } = useSession();
  const [editing, setEditing] = useState<number | null>(null);
  if (!shown) return null;

  const { meta, ts, listen } = shown;
  const track = trackOf(meta);
  const live = ts === null;
  const artistMbid = meta.mbid_mapping?.artist_mbids?.[0] ?? meta.additional_info?.artist_mbids?.[0] ?? null;
  const release = meta.release_name || null;
  // Darkened by half: white text stays over 4.5:1 on any artist's colour.
  const background = `color-mix(in oklab, ${artistColor({ mbid: artistMbid, name: track.artist }).bg} 50%, black)`;
  // The clock is only read for a track found after hydration (`live` starts false).
  // eslint-disable-next-line react-hooks/purity
  const nth = playNumber(facts, track, ts ?? Math.floor(Date.now() / 1000));
  const isTop = topArtist
    ? artistMbid && topArtist.mbid
      ? artistMbid === topArtist.mbid
      : topArtist.name.toLowerCase() === track.artist.toLowerCase()
    : false;
  const isOwner = !!session?.user?.isOwner;
  const canEdit = isOwner && !!listen && !!listenMsid(listen);

  return (
    <section
      id="now"
      aria-labelledby="now-title"
      className="@container flex min-w-0 flex-col justify-end overflow-hidden rounded-xl text-white"
      style={{ backgroundColor: background }}
      suppressHydrationWarning
    >
      <div className="flex min-w-0 items-center gap-4 p-4 @xl:items-end @xl:gap-6 @xl:p-6">
        <CoverArt
          key={`${track.artist}|${release ?? track.track}`}
          src={caaUrlFromListen(meta, 500)}
          alt=""
          rounded="md"
          className="size-28 shrink-0 shadow-xl @xl:size-56"
          fallbackArtist={track.artist}
          fallbackAlbum={release ?? undefined}
          fallbackTrack={release ? undefined : track.track}
        />
        <div className="min-w-0 flex-1" aria-live="polite">
          <p className="flex items-center gap-1.5 text-sm text-white/80">
            {live && (
              <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-white motion-reduce:animate-none" aria-hidden />
            )}
            <span className="truncate">
              {live ? tNow("live") : <><span className="@max-xl:sr-only">{tNow("last")} · </span><RelativeTime value={ts} /></>}
            </span>
          </p>
          <h2
            id="now-title"
            className="mt-1 line-clamp-2 text-2xl leading-tight font-semibold tracking-tight text-balance break-words @xl:text-4xl @3xl:text-5xl"
          >
            <Link
              href={recordingHref({ mbid: track.mbid, artist: track.artist, title: track.track })}
              prefetch={false}
              className="underline-offset-4 hover:underline"
            >
              {track.track}
            </Link>
          </h2>
          <p className="mt-1 text-sm @max-xl:truncate @xl:mt-2 @xl:line-clamp-2 @xl:text-lg">
            <Link href={artistHref({ mbid: artistMbid, name: track.artist })} prefetch={false} className={linkClass}>
              {track.artist}
            </Link>
            {release && (
              <>
                <span aria-hidden className="mx-1.5 opacity-60">·</span>
                <Link
                  href={releaseGroupHref({
                    mbid: meta.additional_info?.release_group_mbid,
                    artist: track.artist,
                    title: release,
                  })}
                  prefetch={false}
                  className={linkClass}
                >
                  {release}
                </Link>
              </>
            )}
          </p>
          <div className="hidden @xl:block">
            <Fact nth={nth} artist={isTop ? track.artist : null} username={username} />
          </div>
        </div>
      </div>
      <div className="px-4 pb-4 empty:hidden @xl:hidden">
        <Fact nth={nth} artist={isTop ? track.artist : null} username={username} className="mt-0" />
      </div>
      {isOwner && (
        <div className="flex flex-wrap gap-2 px-4 pb-4 @xl:px-6 @xl:pb-6">
          <LoveAction mbid={track.mbid} track={track.track} />
          {canEdit && (
            <button
              type="button"
              className={buttonClass}
              aria-expanded={editing === listen.listened_at}
              onClick={() => setEditing((v) => (v === listen.listened_at ? null : listen.listened_at))}
            >
              <Pencil className="size-4" aria-hidden />
              {tActions("edit")}
            </button>
          )}
        </div>
      )}
      {canEdit && editing === listen.listened_at && (
        <div className="bg-card text-card-foreground m-2 mt-0 rounded-lg p-3">
          <ListenEditForm
            listen={listen}
            onClose={() => setEditing(null)}
            onSaved={(edit) => {
              onEdited(listen, edit);
              setEditing(null);
            }}
          />
        </div>
      )}
    </section>
  );
}
