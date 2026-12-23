---
paths:
  - "app/**/artist/**"
  - "app/**/recording/**"
  - "app/**/release-group/**"
  - "app/api/search/**"
  - "components/achordion/artist-*"
  - "components/achordion/*-owner-stats.tsx"
  - "lib/*-owner-stats*"
  - "components/achordion/credits-list.tsx"
  - "components/layout/artist-search.tsx"
  - "lib/artist-*"
  - "lib/mb-credits*"
  - "lib/audiodb*"
  - "lib/clients/theaudiodb.ts"
---

# Artist, album and track data

- **Artist search** (header, `components/layout/artist-search.tsx`) calls `/api/search/artists` (rate kind `search`, 60/min): the owner's own artists from the history first (`lib/artist-search.ts`, accent-folded, word-start matches first), then one MusicBrainz `searchArtists` call with a 5 s deadline (fails soft with `catalogError`). The artist page shows the owner's numbers for that artist (`<ArtistOwnerStats>`, pure maths in `lib/artist-owner-stats.ts`): listens, rank, share, 12 months, top tracks, and a comparison with ListenBrainz's worldwide listeners. Listens without MBIDs match by exact artist name.
- **The owner's side of an album or a track** comes from the history alone, streamed in `<Suspense>`: `<AlbumOwnerStats>`, the per-track bars and `<OtherAlbums>` (`lib/album-owner-stats.ts`), `<TrackOwnerStats>` (`lib/track-owner-stats.ts`). An album is matched by release group, then edition, then names. "Start to finish" means every track in one session, tracks under 30 s left out because players don't report them. The cards share `owner-stats-parts.tsx` with the artist page.
- **MusicBrainz relations and credits**: `getArtist` also asks `label-rels`, `getRelease` `artist-rels+labels`, `getRecording` `artist-rels+work-rels+work-level-rels` (still one call each). Read them only through the pure helpers: `lib/artist-relations.ts` (`normalizeArtistRelations` → members / memberOf / collaborations / related with the raw type, direction and attributes; `ARTIST_RELATION_TYPES` maps types to `Entity.relations.*` labels; `relatedArtistRows`, `artistLabels`) and `lib/mb-credits.ts` (`creditsFromRelations` → role groups in `CREDIT_ROLES` order, writers read from the performed works; `releaseLabels`). `<CreditsList>` renders credits on track and album pages; the artist sidebar lists related artists and labels (labels link to musicbrainz.org, there's no label page).
- **TheAudioDB** (`lib/clients/theaudiodb.ts`, pure parsing in `lib/audiodb.ts`) gives the artist page a banner (or the logo on a dark strip: those logos are drawn for dark backgrounds), credited with a link back, and the biography when Wikipedia has none, in the visitor's language else English, cut at a sentence near 1,200 characters. Looked up by MBID, kept 30 days in the `theaudiodb.json` lookup store; `THEAUDIODB_API_KEY` is optional (public test key, 30 requests a minute). Both are started unawaited by the page and stream in. Lyrics (LRCLIB) were turned down by the owner: don't add them.
- Every artist colour comes from `artistColor({ mbid, name })` (`lib/artist-color.ts`), never the rank. It is the artist's own colour when one was computed, else a stable hash onto a fixed palette. Own colours: the cache warm-up (`lib/cache-warmup.ts` → `lib/artist-color-server.ts`) takes the owner's top 150 artists, shrinks the cover of their most played album (then their cached photo) with sharp, and runs Material You's quantizer + Score (`lib/artist-palette.ts`, pure, tested; `@material/material-color-utilities` pinned to 0.3.0 because 0.4.0's ESM has extensionless imports Node can't load), tone fixed so the ink is ≥ 4.5:1. Greyscale pictures keep the hash. Colours live in the `kv` store `artist-colors` (redone after 30 days, failures after 2), are held in a `globalThis` table shared by every bundle, and reach the browser through an inline script in the root layout (MBIDs + hex only). Lists go through `distinctArtistColors()`, which drops an own colour too close in hue (< 24°) to one already shown. Artist bars and avatar fallbacks (coloured tile + initial) use it; album and track bars stay monochrome (`bg-chart-1`).
