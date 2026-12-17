import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { ArtistDetail } from "@/lib/clients/musicbrainz";
import { resolveArtistImage } from "@/lib/artist-image";
import { cn } from "@/lib/utils";
import { artistColor, artistInitial } from "@/lib/artist-color";
import { cachedImageSrc } from "@/lib/image-proxy";

interface ArtistAvatarProps {
  /** Artist MBID — drives the Wikidata/fanart lookup and the DiceBear
   *  fallback seed. When null/absent (e.g. a ListenBrainz stats row with
   *  no mapped MBID) we skip the lookup and seed DiceBear by name, so the
   *  avatar is a geometric shape rather than a blank circle. */
  mbid?: string | null;
  /** Display name used for alt text and the initial fallback. */
  name: string;
  /**
   * Pre-fetched MB artist detail. Pass when the caller already has
   * the full artist (so we share a single MB request via Next's auto-
   * dedupe) — the artist page does this. Otherwise we fetch on demand.
   */
  artist?: ArtistDetail | null;
  /** Tailwind sizing class (e.g. "size-9"). */
  className?: string;
  fallbackClassName?: string;
  /** Width passed to Commons' resizer. Default 512 covers hero avatars. */
  width?: number;
}

/**
 * Avatar for an MB artist. Self-resolves: looks up the artist's
 * Wikidata link via MB url-rels, fetches the P18 image filename, and
 * builds a Commons-hosted thumbnail. Falls back to a DiceBear shape
 * keyed by MBID when there's no Wikidata image. Always async — wrap
 * in Suspense at the call site if you don't want to block the parent.
 *
 * Next's request-scoped fetch dedupe means multiple ArtistAvatars on
 * the same page (or page + sidebar) for the same MBID share a single
 * MB request. The MB and Wikidata caches make repeat visits ~free.
 */
export async function ArtistAvatar({
  mbid,
  name,
  artist,
  className,
  fallbackClassName,
  // 256px covers the largest place we render this avatar (the artist
  // page hero at size-24 = 96px CSS, which is 288px on a 3× mobile)
  // with a small headroom for retina, and Wikipedia/Wikidata round-
  // up to ~320px on the standard thumbnail ladder. Asking for 512
  // here was triggering Wikipedia to serve the 960px cached variant
  // — ~280KB instead of ~30KB on artist hero loads. Lighthouse
  // image-delivery-insight flagged this as ~95% wasted bytes on the
  // largest image on the artist page. Callers that legitimately need
  // a bigger size (none today) can override via the `width` prop.
  width = 256,
}: ArtistAvatarProps) {
  // The Wikidata/fanart chain is MBID-keyed; with no MBID there's nothing
  // to resolve, so skip straight to the name-seeded DiceBear fallback.
  const { url } = mbid
    ? await resolveArtistImage(mbid, artist, width, name)
    : { url: null };
  const color = artistColor({ mbid, name });
  return (
    <Avatar className={className}>
      {url && <AvatarImage src={cachedImageSrc(url, 160)} alt={name} />}
      <AvatarFallback
        className={cn("font-semibold", fallbackClassName)}
        style={{ backgroundColor: color.bg, color: color.ink }}
      >
        <span aria-hidden>{artistInitial(name)}</span>
      </AvatarFallback>
    </Avatar>
  );
}
