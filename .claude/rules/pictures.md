---
paths:
  - "lib/image-*"
  - "lib/clients/album-art.ts"
  - "lib/clients/itunes.ts"
  - "lib/clients/fanart*"
  - "app/img/**"
  - "app/api/album-cover/**"
  - "app/api/artist-image/**"
  - "components/achordion/cover-art.tsx"
  - "components/achordion/*artist-avatar.tsx"
  - "next.config.ts"
---

# Covers and artist photos

- **Artist photos and covers** (`/api/artist-image`, `/api/album-cover`) are cached on the volume through `cachedLookup` (`lib/lookup-cache.ts`: 30 days for a hit, 1 day for a miss), because Next's data cache is wiped on each deploy. Artist photos fall back Wikidata → fanart.tv (optional `FANART_API_KEY`) → Deezer (keyless, exact name match only). **One photo per artist everywhere**: `resolveArtistImage()` caches by MBID (`v3:mbid:<mbid>`, one 330 px Wikimedia width) and the artist page, its share card and `/api/artist-image` all go through it, so a photo found on the artist page shows in every avatar. A hit is also stored under the artist's name for MBID-less rows. A miss caused by a failed MusicBrainz call is not cached. Covers: Cover Art Archive first (`<CoverArt src>`), then `/api/album-cover`: fanart.tv album cover when the caller passes `fallbackMbid` (release group) and the key is set, then iTunes → Deezer. The cache key records whether the key was set, so adding it later re-resolves covers.
- **AVIF copies of covers and photos**: `<CoverArt>`, `<LazyArtistAvatar>` and `<ArtistAvatar>` wrap remote picture URLs with `cachedImageSrc(url, displayPx)` (`lib/image-proxy.ts`, pure), giving `/img?w=<96|160|320|640>&u=<url>`. Only https URLs on the trusted picture hosts are wrapped (same list as CSP `img-src`); anything else is left as is. `/img` (`app/img/route.ts`) serves the stored AVIF or WebP (`Accept` negotiation, 30 days cache) or, on a miss, queues one conversion at a time (`lib/image-cache.ts`) and 307s to the original with `no-store`, so a cold page is never slower. Sources are fetched by `fetchImageSource` (`lib/image-fetch.ts`: manual redirects, each back onto a trusted host, 15 MB cap). Files live in `DATA_DIR/images`, rows in the `images` table; `IMAGE_CACHE_MB` (default 1000) caps the total, least recently served dropped first. The retry inside `<CoverArt>` / `<LazyArtistAvatar>` goes to the original host directly. When adding a picture host, extend both CSP `img-src` and `HOST_RULES`.

- **`<CoverArt>` rides out transient Cover Art Archive failures.** CAA 302-redirects to individually flaky archive.org nodes; `<CoverArt>` retries once (cache-busted, so the redirect resolves to a fresh node) before the `Disc3` placeholder. Keep that retry.
- `/api/album-cover` and `/api/artist-image` answer with `Cache-Control: public` and a long `stale-while-revalidate`: a picture URL barely changes once known.
