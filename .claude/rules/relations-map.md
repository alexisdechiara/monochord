---
paths:
  - "app/**/relations/**"
  - "components/achordion/relations/**"
  - "lib/artist-graph*"
  - "lib/relations-view*"
  - "lib/disc-relax*"
---

# Relations page

- **Relations page** (`/relations`): the owner's artists as a WebGL point cloud. After the cache warm-up, `lib/artist-graph.ts` fetches each artist's MusicBrainz genres, tags, artist relations, year and country (background lane) and ListenBrainz similar artists (one call a second at most, a failed list asked again on up to 3 later runs) into the `kv` store `artist-graph-sources` (entries `v: 2`, 30 days). `buildArtistGraph()` (`lib/artist-graph-core.ts`, pure, tested) links them (genre nearest neighbours, collaborations incl. artists credited together, band membership, similar, and "played together" from the owner's own sessions, `sessionPairs()`) and groups them into galaxies (Louvain, seeded). Themes are MusicBrainz tags that aren't genres. Shapes shared with the browser are in `lib/artist-graph-types.ts`: client code imports from there, never from the core.
  - **Layout is computed on the server** (`lib/artist-graph-layout.ts`: ForceAtlas2 with links inside a galaxy pulling harder, then `lib/disc-relax.ts` removes overlaps) and starts from the previous map so it only shifts. The result is stored in `artist-graph` (`{ graph, scale }`, graph `v: 2`); a graph of an older version is redrawn on the first visit from what is stored. Changing the shape of the graph means bumping that version.
  - `/api/relations/graph` serves it with per-period listen counts; "no map yet" is never cached. `isOnArtistMap()` drives the artist page's link to `/relations?artist=<MBID>`.
  - In the browser, `components/achordion/relations/engine.ts` owns the camera and draws one cosmos.gl frame at a time (no simulation), with names, galaxy titles and rings on a 2D canvas above; the maths (camera, sizes, name and title placement, lenses) is pure in `lib/relations-view.ts` (tested). The map never takes the page's scroll: plain wheel and one finger scroll the page, Ctrl/⌘ + wheel and two fingers move the map, except in full screen.
  - The canvas is dark in both themes. Link colours were checked for colour-blind readers: keep them told apart by dash as well as hue. Everything on the map is also in the panel's lists. Never draw lyrics: a later lyrics-themes job keeps only theme scores.
