---
paths:
  - "lib/clients/musicbrainz.ts"
  - "lib/ttl-cache.ts"
  - "lib/favicon.ts"
  - "components/achordion/external-links.tsx"
  - "components/achordion/discography*"
  - "app/artist/lookup/**"
  - "app/recording/lookup/**"
  - "app/release-group/lookup/**"
---

# MusicBrainz client

`lib/clients/musicbrainz.ts` exposes Zod-validated, cache-tagged fetchers. A few patterns to know:

- **`mbFetch`** is the rate-limited fetch wrapper (1 req/sec). Always use it, never raw `fetch` against `musicbrainz.org`.
- **`partitionArtistRelations({ relations })`** splits `url-rels` from `artist-rels`, used everywhere.
- **`categorizeLinks(urls)`** further splits url-rels into `streaming` / `social` / `other`. Filters dead hosts (Google+, Rdio, Vine, Grooveshark, etc. — see `DEAD_HOST_FRAGMENTS`) at the data layer so they never reach any sidebar / row. Streaming goes in the favicon row; other goes in the sidebar's "Other Links."
- **`pickCanonicalRelease(rg)`** picks the **XW (worldwide) release first**, then earliest. MB editors conventionally attach Spotify/Apple url-rels to the XW release because those links apply globally — the album page merges url-rels from both the rg and the canonical release.
- **`searchArtists` / `searchReleaseGroups` / `searchRecordings`** power the lookup routes; quote the name to bias toward exact-phrase matches.
- **`bucketDiscography(groups)`** filters out non-studio secondary types (Compilation, Live, Remix, Soundtrack, Demo, Audio drama, Spokenword, Interview, DJ-mix) and groups Albums / EPs / Singles. Mixtape/Street is deliberately NOT filtered — mixtapes are a first-class released format in hip-hop/rap (see #82). The artist page combines Album + EP into a synthetic "Studio" bucket sorted by date for the "Albums + EPs" filter, with `<ReleaseTypeChip>` overlays so users can tell formats apart.

## Streaming favicon row — priority + URL canonicalization

`<ExternalLinks>` sorts streaming favicons by an explicit priority list: **Bandcamp → Spotify → Apple Music → Tidal → Qobuz → SoundCloud → YouTube Music → YouTube → everything else**. Defined in `STREAMING_HOST_PRIORITY` (`components/achordion/external-links.tsx`).

The `href` rendered for Apple Music / iTunes / Spotify URLs is run through `normalizeStreamingUrl`, which strips the country / `intl-XX` path segment so the user's geo gets routed correctly by the destination service rather than getting forced into whichever store the MB editor used.

Favicon hosts are normalized through `faviconUrl(host)` / `faviconHost(host)` in `lib/favicon.ts` — currently rewrites `<artist>.bandcamp.com` to `bandcamp.com` so artist subdomains always show the canonical Bandcamp orange-dot favicon instead of whatever (or nothing) each artist has configured. Add new rewrite rules to `FAVICON_HOST_REWRITES` if other tenant-subdomain services join the row.

`<IconTooltip>` shows the friendly site name (X for twitter.com / x.com, MusicBrainz for musicbrainz.org, etc.).
