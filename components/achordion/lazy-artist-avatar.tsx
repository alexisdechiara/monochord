"use client";

import { useEffect, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { artistColor, artistInitial, type ArtistColor } from "@/lib/artist-color";
import { cachedImageSrc } from "@/lib/image-proxy";
import { cn } from "@/lib/utils";

/**
 * Client-side artist avatar with non-blocking image lookup.
 *
 * Paints DiceBear immediately (so the row never waits) and swaps in the real
 * Wikidata/fanart.tv thumbnail once `/api/artist-image` resolves. The
 * server-side `<ArtistAvatar>` is the right tool when you have one artist
 * (hero, sidebar primary). For lists of N artists this avoids N rate-limited
 * MusicBrainz round-trips on the server render path.
 */
export function LazyArtistAvatar({
  mbid,
  name,
  className,
  fallbackClassName,
  width = 128,
  color: colorOverride,
  initialUrl,
}: {
  /** Artist MBID when known. When null/absent (e.g. a ListenBrainz stats row
   *  that never mapped to one), we look up by `name` instead — the API
   *  resolves name→MBID server-side — so the real photo still shows. */
  mbid?: string | null;
  name: string;
  className?: string;
  fallbackClassName?: string;
  width?: number;
  /** Tile colour when the row sits in a list that de-duplicates colours
   *  (`distinctArtistColors`), so the tile matches the row's bar. */
  color?: ArtistColor;
  /** Photo already known on the server (from the volume cache): a URL, or
   *  `null` for a known miss. Left out when unknown, so the lookup runs. */
  initialUrl?: string | null;
}) {
  const known = initialUrl !== undefined;
  const [imageUrl, setImageUrl] = useState<string | null>(initialUrl ?? null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    // The server already answered from its cache: no round-trip.
    if (known) return;
    // Look up by MBID when we have one; otherwise by name, which the API
    // resolves to an MBID server-side (rate-limited + cached) so a MBID-less
    // row can still reach the MBID-keyed Wikidata/fanart chain. Both are the
    // same quoted search the name-link's /artist/lookup uses. See #106.
    const query = mbid
      ? `mbid=${encodeURIComponent(mbid)}&name=${encodeURIComponent(name)}&width=${width}`
      : name
        ? `name=${encodeURIComponent(name)}&width=${width}`
        : null;
    if (!query) return;
    let canceled = false;
    // Low priority: a page of artists starts dozens of these, and they
    // must not hold up a navigation or an error message in the queue.
    fetch(`/api/artist-image?${query}`, { priority: "low" })
      .then((r) => (r.ok ? r.json() : { url: null }))
      .then((data: { url: string | null }) => {
        if (!canceled && data.url) setImageUrl(data.url);
      })
      .catch(() => {
        // Silent — DiceBear placeholder stays.
      });
    return () => {
      canceled = true;
    };
  }, [known, mbid, name, width]);
  // Until (or unless) a photo resolves, the fallback is a tile in the
  // artist's own colour with their initial: the same colour the artist
  // gets in every bar and chart.
  const color = colorOverride ?? artistColor({ mbid, name });
  return (
    <Avatar className={cn("size-10 shrink-0", className)}>
      {imageUrl && (
        <AvatarImage
          // Remount on retry so the image is requested again.
          key={attempt}
          // First try from Monochord's AVIF cache, the retry from the source.
          src={attempt === 0 ? cachedImageSrc(imageUrl, 48) : imageUrl}
          alt={name}
          onLoadingStatusChange={(status) => {
            // Image hosts (Wikimedia above all) throttle bursts with a 429;
            // one delayed retry recovers most of those photos.
            if (status === "error" && attempt === 0) {
              setTimeout(() => setAttempt(1), 2000);
            }
          }}
        />
      )}
      <AvatarFallback
        className={cn("text-xs font-semibold", fallbackClassName)}
        style={{ backgroundColor: color.bg, color: color.ink }}
      >
        <span aria-hidden>{artistInitial(name)}</span>
      </AvatarFallback>
    </Avatar>
  );
}
