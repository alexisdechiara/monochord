---
paths:
  - "app/**/relations/**"
  - "components/achordion/relations/**"
  - "lib/artist-graph*"
  - "lib/relations-*"
  - "components/achordion/overview/relations-card.tsx"
  - "app/api/relations/**"
  - "lib/disc-relax*"
---

# Relations page

- **Relations page** (`/relations`): the owner's artists as a WebGL point cloud. After the cache warm-up, `lib/artist-graph.ts` fetches each artist's MusicBrainz genres, tags, artist relations, year and country (background lane) and ListenBrainz similar artists (one call a second at most, a failed list asked again on up to 3 later runs) into the `kv` store `artist-graph-sources` (entries `v: 2`, 30 days). `buildArtistGraph()` (`lib/artist-graph-core.ts`, pure, tested) links them (genre nearest neighbours, collaborations incl. artists credited together, band membership, similar, and "played together" from the owner's own sessions, `sessionPairs()`) and groups them into galaxies (Louvain, seeded). Themes are MusicBrainz tags that aren't genres. Shapes shared with the browser are in `lib/artist-graph-types.ts`: client code imports from there, never from the core.
  - **Layout is computed on the server** (`lib/artist-graph-layout.ts`: ForceAtlas2 with links inside a galaxy pulling harder, then `lib/disc-relax.ts` removes overlaps) and starts from the previous map so it only shifts. The result is stored in `artist-graph` (`{ graph, scale }`, graph `v: 2`); a graph of an older version is redrawn on the first visit from what is stored. Changing the shape of the graph means bumping that version.
  - `/api/relations/graph` serves it with per-period listen counts; "no map yet" is never cached. `isOnArtistMap()` drives the artist page's link to `/relations?artist=<MBID>`.
  - In the browser, `components/achordion/relations/engine.ts` owns the camera and draws one cosmos.gl frame at a time (no simulation), with names, galaxy titles and rings on a 2D canvas above; the maths (camera, sizes, name and title placement, lenses) is pure in `lib/relations-view.ts` (tested). The map never takes the page's scroll: plain wheel and one finger scroll the page, Ctrl/⌘ + wheel and two fingers move the map, except in full screen.
  - **A way between two artists** (`?artist=A&to=B`): `artistPath()` (`lib/relations-path.ts`, pure, tested) finds it over the kinds of link shown: fewest artists first, then firm links before shared genres. The engine draws it over the map (`Emphasis.path`); the panel says what ties each step.
  - **Replay ("Voir l'évolution"), day by day**: `/api/relations/timeline` (fetched when the replay starts) gives each artist's listens per day in `displayTimeZone()` (`lib/relations-replay.ts`, pure, tested), in the node order of one `builtAt`. The engine owns the clock (`startReplay()`, `seekReplay()`…), React only follows it (`watchReplay()`): each frame, sizes ease towards the current day's and links fade in, so nothing jumps between two days. Artists grow where they will end up, so nothing moves; one not heard yet has a radius of 0 and is neither drawn, named nor clickable. With reduced motion it doesn't start by itself.
  - **Toolbar**: four selects that look alike (period, colours, links, theme), each showing its current value; a menu's label must sit inside a `DropdownMenuGroup` (Base UI throws otherwise). The legend of the link kinds is under the map.
  - **Bridges** (artists tied to several galaxies) fold over the map (`map-overlay.tsx`): folded at first on a narrow map, hidden during the replay. Open on a wide map, the panel reserves its place (`engine.reserve()`) so that no galaxy is under it. The side panel lists them only without WebGL.
  - **Overview block**: the server's still picture first; the live map (`relations-preview-map.tsx`) is loaded only when the visitor reaches for it (mouse over, touch, zoom button), so the overview doesn't pay for WebGL. It zooms, pans and picks an artist, nothing more.
  - **Still pictures**: `relationsPicture()` (`lib/relations-picture.ts`, pure, tested) works out places and names, `pictureSvg()` draws it without any text (the container has no fonts, and no name can get into an SVG). `lib/relations-picture-server.tsx` makes `/og/relations.png?format=landscape|square|story` (satori writes the names) and the overview's `relations` block, whose names are HTML over `/og/relations.svg?shape=wide|compact&v=<builtAt>`. Colours, strokes or sizes changed in `lib/relations-view.ts` change the live map and the pictures together.
  - The canvas is dark in both themes. Link colours were checked for colour-blind readers: keep them told apart by dash as well as hue. Everything on the map is also in lists (side panel, bridges). Never draw lyrics: a later lyrics-themes job keeps only theme scores.
