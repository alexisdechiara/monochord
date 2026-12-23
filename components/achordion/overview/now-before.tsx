"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { CoverArt } from "@/components/achordion/cover-art";
import { RelativeTime } from "@/components/achordion/relative-time";
import { caaUrlFromListen } from "@/lib/clients/coverart";
import { artistHref, recordingHref } from "@/lib/entity-links";
import { listenRowKey } from "@/lib/listen-ref";
import { cn } from "@/lib/utils";
import { trackOf, useNow } from "./now-provider";

const COUNT = 8;
/** Rows on a phone: the rest is one tap away. */
const PHONE_COUNT = 3;

/** The listens before the one in the first block: covers, or a short list on a narrow screen. */
export function NowBefore() {
  const t = useTranslations("Overview");
  const { before } = useNow();
  const listens = before.slice(0, COUNT);
  if (listens.length === 0) return null;
  return (
    <section id="before" aria-labelledby="before-title" className="@container py-4">
      <div className="mb-2 flex items-center justify-between gap-3 @xl:mb-4">
        <h2 id="before-title" className="text-lg leading-6 font-semibold">
          {t("now.before")}
        </h2>
        <Link
          href="/listens"
          className="text-primary inline-flex items-center gap-1 text-sm font-medium underline-offset-4 hover:underline pointer-coarse:min-h-11"
        >
          {t("recentAll")}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </div>
      <ul className="@xl:grid @xl:grid-cols-4 @xl:gap-x-4 @xl:gap-y-6 @4xl:grid-cols-8">
        {listens.map((l, i) => {
          const meta = l.track_metadata;
          const track = trackOf(meta);
          const artistMbid = meta.mbid_mapping?.artist_mbids?.[0] ?? meta.additional_info?.artist_mbids?.[0];
          return (
            <li
              key={listenRowKey(l)}
              className={cn(
                "group relative flex min-w-0 items-center gap-3 py-2 @xl:block @xl:py-0",
                i >= PHONE_COUNT && "@max-xl:hidden",
              )}
            >
              <div className="shrink-0 overflow-hidden rounded-md">
                <CoverArt
                  src={caaUrlFromListen(meta, 250)}
                  alt=""
                  rounded="md"
                  className="size-10 transition-transform duration-300 ease-(--ease-out-quart) group-hover:scale-[1.03] @xl:aspect-square @xl:h-auto @xl:w-full"
                  fallbackArtist={track.artist}
                  fallbackAlbum={meta.release_name ?? undefined}
                  fallbackTrack={meta.release_name ? undefined : track.track}
                />
              </div>
              <div className="min-w-0 flex-1 @xl:mt-2">
                <p className="truncate text-sm font-medium">
                  <Link
                    href={recordingHref({ mbid: track.mbid, artist: track.artist, title: track.track })}
                    prefetch={false}
                    className="after:absolute after:inset-0 hover:underline"
                  >
                    {track.track}
                  </Link>
                </p>
                <p className="text-muted-foreground truncate text-xs">
                  <Link
                    href={artistHref({ mbid: artistMbid, name: track.artist })}
                    prefetch={false}
                    className="hover:text-foreground relative z-10 pointer-coarse:py-1"
                  >
                    {track.artist}
                  </Link>
                </p>
              </div>
              <p className="text-muted-foreground shrink-0 text-xs @xl:mt-0.5">
                <RelativeTime value={l.listened_at} />
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
