<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

---

# Monochord — agent guide

Companion to [`README.md`](./README.md). Monochord is a **single-owner ListenBrainz dashboard**, forked from [Achordion](https://github.com/jherskowitz/achordion) (MIT). One instance shows one person's listening (`OWNER_USERNAME`); visitors browse read-only, and only the owner, signed in with MusicBrainz, can change anything (love / unlove, delete a listen). Anyone can run their own instance for their own account: nothing may be hard-coded to a specific user.

Stack: Next.js 16 (App Router) + TypeScript, Tailwind CSS v4, shadcn/ui (Base UI), Auth.js v5 (MusicBrainz OAuth), next-intl, Zod, React Query, Recharts. **Heed the warning at the top**: read `node_modules/next/dist/docs/` before reaching for an API.

What was removed from Achordion and must not come back without the owner asking: multi-user surfaces (feed, follows, user search, community, similar users), playlists and radio, Parachord deep links, Bluesky, CritiqueBrainz, Odesli / track-links cache, external charts, feature flags, announcements, Upstash, Vercel Analytics. `/user/*` redirects to `/`.

---

## Monochord-specific rules

### Every user-facing string goes through next-intl

- The interface follows the **visitor's** language: `NEXT_LOCALE` cookie → `Accept-Language` → `DEFAULT_LOCALE` env → English. No locale prefix in URLs. Config: `lib/i18n/config.ts`, `i18n/request.ts`.
- Messages live in `messages/en.json` and `messages/fr.json`. **Add every key to both files**; `lib/i18n/messages.test.ts` fails on any key present in one and not the other.
- Server components: `getTranslations(ns)` / `getFormatter()` in async components, `useTranslations(ns)` / `useFormatter()` in sync ones (both work in server and client components). Client components: `useTranslations`.
- Numbers and dates: `format.number(...)`, `format.dateTime(...)`, `<RelativeTime>` (uses `Intl.RelativeTimeFormat`). Never `toLocaleString()` without the visitor's locale.
- Plurals use ICU (`{count, plural, one {# listen} other {# listens}}`). Rich text uses `t.rich` with tag callbacks.
- Pure helpers that produce text (bio, archetypes, milestones, upstream errors) return **ids + params**, never sentences; the component renders them through messages. Server actions return **error codes** (`ActionErrorCode`), not sentences.
- MusicBrainz enum values (artist type, release type) are translated through `Entity.artistType.*` / `Entity.releaseType.*` with `t.has()` and a raw-value fallback.
- French copy uses "tu". Brand names are never abbreviated (see the convention below).
- HTML varies by language, so pages are never shared-CDN-cached.

### Owner vs visitor

- `lib/owner-name.ts` (`ownerUsername()`) reads `OWNER_USERNAME`. Profile routes live in `app/(app)/(profil)/` at `/`, `/listens`, `/stats`, `/loves`.
- `lib/owner-name.ts` also holds the pure checks (`isOwnerName`, `checkOwner`); `lib/owner.ts` (server-only) wraps them with the session: `currentViewer()`, `isOwner()`, `requireOwner()`.
- **Every write server action calls `requireOwner()` first**, before reading the token or the input, and returns its error code on failure. See `app/(app)/track/actions.ts`.
- The server-side ListenBrainz token (`LISTENBRAINZ_TOKEN`) is read only through `getLbTokenForRequest()` (`lib/lb-token.ts`), which returns it only when `isOwner()` (rule in `lib/lb-token-policy.ts`, unit-tested). One exception: `getLbTokenForKeptActions()`, for `lib/outbox.ts` only, sends without a session what the owner did while ListenBrainz was down (see "Kept actions"). It is never sent to the client, put in a cookie or logged. ListenBrainz reads are always anonymous.
- Only the owner can sign in: the Auth.js `signIn` callback sends any other MusicBrainz account to `/login?error=NotOwner`. The session exposes `user.isOwner` for client islands.
- Visitors get no write buttons: owner controls are client islands gated on `session.user.isOwner`, and the server render has no session, so the HTML never contains them.
- `/api/user/[name]/*` only serve `OWNER_USERNAME` (404 for anyone else). Their ListenBrainz reads are memoized a few seconds in memory (`lib/short-memo.ts`): every visitor polls the same data. When ListenBrainz fails they answer with the reason (an id), never the technical message: see "When ListenBrainz fails".
- A static unit test (`lib/server-actions.test.ts`) fails when an exported server action under `app/(app)` doesn't start with `requireOwner()` / `ownerToken()`.

### Storage: one SQLite file

- Everything persistent lives in **`DATA_DIR/monochord.db`** (SQLite, `better-sqlite3` + Drizzle, WAL). `getDb()` (`lib/db/index.ts`) opens it once and returns `null` if it can't: every caller then falls back to memory (or, for the history, to the legacy JSON file). Never let a database error reach a render.
- **Schema changes** go in `lib/db/migrations.ts` as a new SQL string appended to `MIGRATIONS` (never edit a shipped one; `PRAGMA user_version` counts them), mirrored in the Drizzle types of `lib/db/schema.ts`. They run at startup from `instrumentation.ts`. Pure database code (`lib/db/open.ts`, `kv-store.ts`, `history-store.ts`) has no `server-only` and is unit-tested on `:memory:` in `lib/db/db.test.ts`.
- A **daily backup** (`lib/db/backup.ts`, SQLite online backup) goes to `DATA_DIR/backups/monochord-YYYY-MM-DD.db`, 7 kept.
- Persistent caches (`lib/json-kv.ts`, used by `lib/lookup-cache.ts`) are stores of the `kv` table, at most 50,000 entries each, expired and oldest pruned. A legacy `DATA_DIR/<name>.json` cache is imported once, then renamed `.imported`. `DATA_DIR/instance.json` (setup wizard) is still a file. Rate limiting is in-memory per instance (`lib/rate-limit.ts`), keyed on the IP from `TRUST_PROXY_HEADER` (rightmost `X-Forwarded-For` by default), and fails open.
- **MusicBrainz answers** are cached twice in front of the 1-request-a-second queue (`mbFetch`, `lib/clients/musicbrainz.ts`): in memory (`lib/ttl-cache.ts`, 1,500 entries) and in the `kv` store `mb-responses` (`lib/persistent-tier.ts`, pure, tested), so a deploy doesn't send every page back through the queue. An entry is fresh for the call's `revalidate`; past that it is kept 30 days and only used when MusicBrainz answers 429 / 5xx / times out. Answers over 512 kB aren't stored. Stored answers are re-parsed with the call's Zod schema, so a schema change just reads old rows as missing.
- Entity URLs whose id isn't an MBID (`/artist/foo`) get a 404 from `proxy.ts` (`isMalformedEntityPath`) before any MusicBrainz call.
- The owner's **full listening history** is kept in the `listens` and `history_meta` tables (`lib/listen-history.ts`, storage in `lib/db/history-store.ts`, pure rules in `lib/listen-history-core.ts`) and held in memory; saves write only the listens that changed. A pre-database `DATA_DIR/listens-<owner>.json` is imported once (copy kept in `DATA_DIR/backups/`, file renamed `.imported`). The first sync walks the whole history backwards with `max_ts` (1,000 listens per call, one call per second, resumable); afterwards the newest listens are topped up every `HISTORY_SYNC_INTERVAL_MINUTES` (timer started in `instrumentation.ts`) and after every owner action. A deleted listen leaves a tombstone for 48 h, so a top-up that still returns it (ListenBrainz deletes in a scheduled batch) or a sync running at the same time can't bring it back. Once a week the cached count is compared with ListenBrainz's; if ListenBrainz has more (listens imported later with old dates), the whole history is walked again. `getListenHistory()` never waits for ListenBrainz: it returns what's on disk plus a status (`empty` / `building` / `ready`); show it with `<HistoryStatusNote>`.
- **Artist photos and covers** (`/api/artist-image`, `/api/album-cover`) are cached on the volume through `cachedLookup` (`lib/lookup-cache.ts`: 30 days for a hit, 1 day for a miss), because Next's data cache is wiped on each deploy. Artist photos fall back Wikidata → fanart.tv (optional `FANART_API_KEY`) → Deezer (keyless, exact name match only). **One photo per artist everywhere**: `resolveArtistImage()` caches by MBID (`v3:mbid:<mbid>`, one 330 px Wikimedia width) and the artist page, its share card and `/api/artist-image` all go through it, so a photo found on the artist page shows in every avatar. A hit is also stored under the artist's name for MBID-less rows. A miss caused by a failed MusicBrainz call is not cached. Covers: Cover Art Archive first (`<CoverArt src>`), then `/api/album-cover`: fanart.tv album cover when the caller passes `fallbackMbid` (release group) and the key is set, then iTunes → Deezer. The cache key records whether the key was set, so adding it later re-resolves covers.
- **AVIF copies of covers and photos**: `<CoverArt>`, `<LazyArtistAvatar>` and `<ArtistAvatar>` wrap remote picture URLs with `cachedImageSrc(url, displayPx)` (`lib/image-proxy.ts`, pure), giving `/img?w=<96|160|320|640>&u=<url>`. Only https URLs on the trusted picture hosts are wrapped (same list as CSP `img-src`); anything else is left as is. `/img` (`app/img/route.ts`) serves the stored AVIF or WebP (`Accept` negotiation, 30 days cache) or, on a miss, queues one conversion at a time (`lib/image-cache.ts`) and 307s to the original with `no-store`, so a cold page is never slower. Sources are fetched by `fetchImageSource` (`lib/image-fetch.ts`: manual redirects, each back onto a trusted host, 15 MB cap). Files live in `DATA_DIR/images`, rows in the `images` table; `IMAGE_CACHE_MB` (default 1000) caps the total, least recently served dropped first. The retry inside `<CoverArt>` / `<LazyArtistAvatar>` goes to the original host directly. When adding a picture host, extend both CSP `img-src` and `HOST_RULES`.
- **ListenBrainz statistics** go through `lib/lb-stats.ts`, which returns a `StatResult` (`lib/stat-result.ts`): `ok` (with `lastUpdated`), `pending` (204 or no rows: ListenBrainz hasn't computed it yet), `none` (nothing for the period) or `error`. Render it with `<StatState result={…}>{(data) => …}</StatState>`, which shows "Stats computed X ago", the "still computing" state or an error with a retry button. The last answer with data (`lb-stats` store, 60 days) is shown with its date when ListenBrainz fails, has nothing newer or takes too long. Never render a stats chart that can be silently empty.
- The overview's numbers (12-month KPIs, calendar, months, hours, tops) are computed from the history by `overviewStats()` (`lib/overview-stats.ts`, pure, tested), bucketed in `displayTimeZone()` (`DISPLAY_TIMEZONE`, default Europe/Paris). "12 months" = the current month and the 11 before it.
- **Memories and rediscoveries** (overview blocks `memories` and `rediscover`) are computed from the history by `lib/listening-memories.ts` (pure, tested): `onThisDay` (same local day in earlier years), `artistAnniversaries` (first listen turning N years old within 7 days, 20 listens minimum) and `rediscoveries` (30+ listens, none in 180 days). No upstream call.
- **Artist search** (header, `components/layout/artist-search.tsx`) calls `/api/search/artists` (rate kind `search`, 60/min): the owner's own artists from the history first (`lib/artist-search.ts`, accent-folded, word-start matches first), then one MusicBrainz `searchArtists` call with a 5 s deadline (fails soft with `catalogError`). The artist page shows the owner's numbers for that artist (`<ArtistOwnerStats>`, pure maths in `lib/artist-owner-stats.ts`): listens, rank, share, 12 months, top tracks, and a comparison with ListenBrainz's worldwide listeners. Listens without MBIDs match by exact artist name.
- **Streaks and records** (`records` block): `listeningRecords()` (`lib/listening-records.ts`, pure, tested) walks the whole history in `displayTimeZone()`: current streak (alive until the end of today), longest streak, busiest day, most listening time in a day (missing durations count `ESTIMATED_TRACK_MS` and are flagged), longest run of one artist / one track back to back (a pause over `LOOP_GAP_S` ends a run).
- **World map** (`world-map` block): ListenBrainz's `artist-map` stat (all time), no MusicBrainz call. Outlines are `lib/world-map-data.ts` (generated by `scripts/build-world-map.mjs`, alpha-3 keys like ListenBrainz), loaded as a client-only chunk (`world-map.tsx` → `next/dynamic` with `ssr: false`) so they don't weigh on every page's HTML; shades from `mapLevel()` (`lib/world-map.ts`).
- **New releases** (`releases` block): the cache warm-up calls `refreshRecentReleases()` (`lib/recent-releases.ts`) at most once a day (or right after the owner changes the rule): `getArtistReleaseGroups()` for the followed artists in the queue's background lane. Admin › Data sets which: the N most played (default 50) or every artist past N listens, 100 at most (setting `releases.follow`, `followRuleSchema`), filtered by `recentReleases()` (`lib/recent-releases-core.ts`, pure, tested: Album / EP / Single, mixtapes kept, last 120 days + next 180) and stored in the `recent-releases` kv store. The card only reads that store; a release group in the history is marked as heard.
- **MusicBrainz relations and credits**: `getArtist` also asks `label-rels`, `getRelease` `artist-rels+labels`, `getRecording` `artist-rels+work-rels+work-level-rels` (still one call each). Read them only through the pure helpers: `lib/artist-relations.ts` (`normalizeArtistRelations` → members / memberOf / collaborations / related with the raw type, direction and attributes; `ARTIST_RELATION_TYPES` maps types to `Entity.relations.*` labels; `relatedArtistRows`, `artistLabels`) and `lib/mb-credits.ts` (`creditsFromRelations` → role groups in `CREDIT_ROLES` order, writers read from the performed works; `releaseLabels`). `<CreditsList>` renders credits on track and album pages; the artist sidebar lists related artists and labels (labels link to musicbrainz.org, there's no label page).
- **Concerts near the owner**: the owner may set an approximate place in Admin › Instance (`concerts` setting: town via Open-Meteo geocoding or the browser's position, always rounded to 0.1° by `roundCoord`, radius, `public` flag). `lib/concerts-server.ts` matches Ticketmaster Discovery music events in the radius (`TICKETMASTER_API_KEY`, optional) against the owner's 300 most played artists (MBID link, else folded name) and adds MusicBrainz events (`getArtistEvents`, background lane) of the top 25; pure parsing and merging in `lib/concerts.ts` (tested). Refreshed by the cache warm-up and on save; stored in the `concerts` kv store. The overview block `concerts` is a client island reading `/api/concerts`, which answers 404 to visitors unless the block is public; `<BlockGrid>` cells collapse when an island renders nothing (`empty:hidden`).
- **TheAudioDB** (`lib/clients/theaudiodb.ts`, pure parsing in `lib/audiodb.ts`) gives the artist page a banner (or the logo on a dark strip: those logos are drawn for dark backgrounds), credited with a link back, and the biography when Wikipedia has none, in the visitor's language else English, cut at a sentence near 1,200 characters. Looked up by MBID, kept 30 days in the `theaudiodb.json` lookup store; `THEAUDIODB_API_KEY` is optional (public test key, 30 requests a minute). Both are started unawaited by the page and stream in. Lyrics (LRCLIB) were turned down by the owner: don't add them.
- Every artist colour comes from `artistColor({ mbid, name })` (`lib/artist-color.ts`), never the rank. It is the artist's own colour when one was computed, else a stable hash onto a fixed palette. Own colours: the cache warm-up (`lib/cache-warmup.ts` → `lib/artist-color-server.ts`) takes the owner's top 150 artists, shrinks the cover of their most played album (then their cached photo) with sharp, and runs Material You's quantizer + Score (`lib/artist-palette.ts`, pure, tested; `@material/material-color-utilities` pinned to 0.3.0 because 0.4.0's ESM has extensionless imports Node can't load), tone fixed so the ink is ≥ 4.5:1. Greyscale pictures keep the hash. Colours live in the `kv` store `artist-colors` (redone after 30 days, failures after 2), are held in a `globalThis` table shared by every bundle, and reach the browser through an inline script in the root layout (MBIDs + hex only). Lists go through `distinctArtistColors()`, which drops an own colour too close in hue (< 24°) to one already shown. Artist bars and avatar fallbacks (coloured tile + initial) use it; album and track bars stay monochrome (`bg-chart-1`).
- **Relations page** (`/relations`): the owner's artists as a WebGL point cloud. After the cache warm-up, `lib/artist-graph.ts` fetches each artist's MusicBrainz genres, tags, artist relations, year and country (background lane) and ListenBrainz similar artists (one call a second at most, a failed list asked again on up to 3 later runs) into the `kv` store `artist-graph-sources` (entries `v: 2`, 30 days). `buildArtistGraph()` (`lib/artist-graph-core.ts`, pure, tested) links them (genre nearest neighbours, collaborations incl. artists credited together, band membership, similar, and "played together" from the owner's own sessions, `sessionPairs()`) and groups them into galaxies (Louvain, seeded). Themes are MusicBrainz tags that aren't genres. Shapes shared with the browser are in `lib/artist-graph-types.ts`: client code imports from there, never from the core.
  - **Layout is computed on the server** (`lib/artist-graph-layout.ts`: ForceAtlas2 with links inside a galaxy pulling harder, then `lib/disc-relax.ts` removes overlaps) and starts from the previous map so it only shifts. The result is stored in `artist-graph` (`{ graph, scale }`, graph `v: 2`); a graph of an older version is redrawn on the first visit from what is stored. Changing the shape of the graph means bumping that version.
  - `/api/relations/graph` serves it with per-period listen counts; "no map yet" is never cached. `isOnArtistMap()` drives the artist page's link to `/relations?artist=<MBID>`.
  - In the browser, `components/achordion/relations/engine.ts` owns the camera and draws one cosmos.gl frame at a time (no simulation), with names, galaxy titles and rings on a 2D canvas above; the maths (camera, sizes, name and title placement, lenses) is pure in `lib/relations-view.ts` (tested). The map never takes the page's scroll: plain wheel and one finger scroll the page, Ctrl/⌘ + wheel and two fingers move the map, except in full screen.
  - **A way between two artists** (`?artist=A&to=B`): `artistPath()` (`lib/relations-path.ts`, pure, tested) finds it over the kinds of link shown: fewest artists first, then firm links before shared genres. The engine draws it over the map (`Emphasis.path`); the panel says what ties each step.
  - **Replay, month by month**: `/api/relations/timeline` (fetched when the replay starts) gives each artist's listens per month in `displayTimeZone()` (`lib/relations-replay.ts`, pure, tested), in the node order of one `builtAt`. Artists grow where they will end up (`replayArrangement()`), so nothing moves; one not heard yet has a radius of 0 and is neither drawn, named nor clickable. With reduced motion it doesn't start by itself.
  - **Still pictures**: `relationsPicture()` (`lib/relations-picture.ts`, pure, tested) works out places and names, `pictureSvg()` draws it without any text (the container has no fonts, and no name can get into an SVG). `lib/relations-picture-server.tsx` makes `/og/relations.png?format=landscape|square|story` (satori writes the names) and the overview's `relations` block, whose names are HTML over `/og/relations.svg?shape=wide|compact&v=<builtAt>`. Colours, strokes or sizes changed in `lib/relations-view.ts` change the live map and the pictures together.
  - The canvas is dark in both themes. Link colours were checked for colour-blind readers: keep them told apart by dash as well as hue. Everything on the map is also in the panel's lists. Never draw lyrics: a later lyrics-themes job keeps only theme scores.
- Monochord runs as a single Docker container behind a reverse proxy. There is no edge cache or firewall in front of it; `proxy.ts` blocks scraper user agents and rate-limits page renders.

### Calling ListenBrainz

- **Every call goes through `lib/clients/listenbrainz.ts`** (`lbFetch` for a read, one helper per write), which hands it to `upstreamCall()` (`lib/upstream-request.ts`) behind one gate per host (`lib/upstream-gate.ts`): four calls at a time, visitors before background work, ListenBrainz's rate-limit headers obeyed, and a pause after five failures in a row (15 s for a visitor's call, doubling up to 2 min for background work). All pure and unit-tested.
- Limits: 8 s for a call and 12 s in all for a page, 20 s and 30 s inside `inBackground()`. One more try at most: for a read after a network error, a 5xx or an unreadable answer; for a write only when the request provably never left. Never after a timeout.
- A body is read as text, then checked with the call's Zod schema: a web page sent with a 200 (seen for hours on 20/12) is a failure and is never cached.
- **Caching is in the client, not in Next's data cache**: in memory (`lib/swr-cache.ts`), fresh for the call's `revalidate`, then served at once while one refresh runs. The owner's data also has its last good answer in the `kv` store `lb-responses` (`lib/last-good.ts`, 30 days): shown when the call fails or takes more than `PATIENCE_MS`, and put back in memory after a restart. `stale: false` opts out (what must not be shown old, callers keeping their own copy); `CATALOG()` is for lookups about the catalog, memory only. Names and covers by recording MBID are kept one by one (`lib/keyed-lookup.ts`, store `lb-recordings`).
- After a write, `forgetListenBrainzUser(owner)` then `revalidatePath` (see `revalidateOwner()` in `app/(app)/track/actions.ts`).
- **No page waits for ListenBrainz before its first paint.** The owner's loves are a promise handed unawaited to `<LovedTracksProvider>`; the profile header gives the playing track 800 ms, then the browser polls. Don't put a cache around a result computed from ListenBrainz: it also remembers "nothing" after one failed call.
- Next bundles these modules several times, so their state (gates, cache, journal) lives on `globalThis` and **`instanceof` isn't reliable between copies**: use `failureOf()`, `refusalOf()`, or `ListenBrainzError`, which redefines it.
- `tuneOutboundConnections()` (`lib/outbound-network.ts`, first thing in `instrumentation.ts`) gives a connection attempt 4 s instead of Node's 250 ms and tries IPv4 first. The Alpine image always gets IPv6 addresses the container can't reach, and without this most calls failed with `fetch failed`. Keep it.
- `LISTENBRAINZ_API_URL` / `LISTENBRAINZ_LABS_API_URL` / `MUSICBRAINZ_API_URL` point the clients at another server. `node tests/stand-in/server.mjs` is one (port 4010): `/__mode?set=e500|e429|e401|html|slow|reset|ok[&only=<part of the path>]` makes it fail the way the real ones do, `/__log` lists what it received.

### When ListenBrainz fails

- A failure has one of six reasons (`ListenBrainzErrorKey`, `lib/upstream-error.ts`: `rateLimited`, `unavailable`, `unreachable`, `timeout`, `invalid`, `rejected`), worded in `Upstream.reasons.*`. API routes send it as `reason`, server actions as `upstream`, a render error as its digest (`LB_*`).
- **The technical message is for the signed-in owner only** (their choice). It stays in the log and in the journal (`lib/upstream-journal.ts`, in memory, the last hour is shown); `/api/upstream-status` gives everyone the state and the reasons, and adds endpoint, code and message when `isOwner()`. Don't send `failure.detail` to the client any other way.
- A card shows `<StatErrorNotice reason>`; inside `<StatErrorScope>` the page shows one banner instead, with the reason, "See more" and "Retry". While that banner is up the page refreshes itself after 30 s, 1 min and 2 min (visible tab only), then leaves it to "Retry". "See more" (`<UpstreamDetailsButton>`, `openUpstreamDetails()`) opens the one status dialog mounted in the app layout.
- Notifications (`useUpstreamToasts()`, rules in `lib/upstream-notice.ts`) are for the owner only, each with "See more": always for an action that didn't go through; once per 10 minutes for a poll or a background call that fails, never while the banner says it; once when ListenBrainz answers again.

### Kept actions

- A love, unlove or deletion that ListenBrainz can't take right now (any reason but `rejected`) is kept in the `pending_actions` table and sent by itself: `deliver()` in `lib/outbox.ts` (rules in `lib/outbox-core.ts`, storage in `lib/db/outbox-store.ts`, both tested). The action answers `{ ok: true, kept: reason }`. Without a database it fails as before.
- **Only keep what can be sent twice without harm**: after a timeout nobody knows if the first try went through. A correction (`editListenAction`) sends a new listen, so it is never kept.
- One row per track or listen (`outboxKey()`); a newer click replaces the row under a new id, and sends about the same key never overlap (`inTurn()`), so the last click wins. Rounds start from a timer (`startOutbox()`, `instrumentation.ts`), 1 to 5 minutes apart while they fail, stop at the first failure, and also run as soon as another change goes through.
- What is waiting already shows: `withPendingLoves()` in the app layout, `withoutPendingUnloves()` in `lib/loves.ts`, and a deleted listen leaves the history at once. **Listens read straight from ListenBrainz go through `withoutDeletedListens()`** before they are shown.
- Only the owner sees the list (`pending` in `/api/upstream-status`, `<PendingActions>` in the status dialog: send now, cancel). A refused action stays there, isn't retried by itself, and a refused love no longer shows (a refused deletion stays hidden until its 48 h mark expires).

### Admin space

- `/admin/*` (`app/(app)/admin/`) is owner-only: the layout redirects anyone else to `/login`, and every action in `app/(app)/admin/actions.ts` starts with `requireOwner()`. Sections are listed in `lib/admin-sections.ts`; the header shows a "Customize" button to the owner only (client island on `session.user.isOwner`).
- Settings the owner edits live in the `settings` table, read with `getSetting(key, zodSchema, fallback)` and written with `setSetting()` (`lib/settings.ts`, memoized in memory, a bad or missing value falls back). Instance settings (time zone, default language, fanart.tv key) still go to `instance.json`; an environment variable always wins and its field is shown read-only.
- The history downloads from `/admin/export/csv` or `/admin/export/json` (owner-only route, 404 otherwise, streamed by `exportChunks()` in `lib/history-export.ts`): CSV with a BOM and formula-like cells defused, JSON in ListenBrainz's listen shape, oldest first.
- Backups download from `/admin/backups/<name>` (owner-only, file name checked against the backup pattern, 404 otherwise).
- e2e specs sign in as the owner with `signInAsOwner()` (`tests/e2e/_owner.ts`), which mints the Auth.js session cookie from `AUTH_SECRET`; they skip when it isn't set.

### Themes

- A theme (`lib/theme.ts`, pure, tested in `lib/theme.test.ts`) is the shadcn colour tokens for light and dark, a radius and a font id. The owner's theme is the `theme` setting (`lib/theme-server.ts`); the root layout injects it as one `<style id="monochord-theme">` with `html:root` / `html.dark` selectors (one step more specific than `globals.css`, so stylesheet order doesn't matter; embed `.embed-theme-*` wrappers get it too). No theme saved = `globals.css` untouched.
- **Only plain colours reach that `<style>`**: every token goes through `isCssColor()` (`lib/color.ts`) in the Zod schema, again in `themeCss()`, and the save action re-validates. Never loosen that regex.
- Fonts a theme can pick are declared in `app/layout.tsx` with `preload: false` (downloaded only when used) and listed in `THEME_FONTS` / `FONT_VARIABLES`. `--font-sans` points at `--font-geist` by default.
- `deriveTheme()` builds a full theme from one accent colour and a grey tone, adjusting lightness until every pair in `CONTRAST_PAIRS` passes WCAG AA; `contrastIssues()` lists failures and the editor asks for confirmation before applying a theme that has some. Import accepts Monochord JSON or shadcn / tweakcn CSS blocks (old bare HSL triplets included).
- `?default-theme=1` (handled in `proxy.ts`: request header + cookie) shows the default look to that browser; `?default-theme=0` stops it.

### Page layout

- `lib/page-layout.ts` (pure, tested) lists each arrangeable page's blocks (`PAGE_BLOCKS`, only the overview for now) and the default arrangement. The owner's arrangement is the `layout.<page>` setting; `resolveLayout()` drops unknown blocks and appends new ones, so **adding a block to a page means adding its id to `PAGE_BLOCKS` and `DEFAULT_LAYOUTS`**, plus a name in `Admin.layout.blocks.names`.
- Pages render blocks through `<BlockGrid layout blocks>` (`components/achordion/block-grid.tsx`): one column on phones, a 6-column grid from `lg`, widths full / two-thirds / half / third, a block can be kept off phones.
- **Free builder**: the owner can add up to `MAX_CUSTOM_BLOCKS` notes (`text-<id>`, plain text, never HTML) and pictures (`image-<id>`) to the overview; they live in the layout with their `content` and render through `<CustomBlock>`. Pictures upload to `POST /admin/media` (owner-only route handler, 8 MB max), are converted once by sharp (`lib/image-encode.ts`) to AVIF + WebP (1600 px) in `DATA_DIR/media`, and are served by `/media/<id>` with `Accept` negotiation and a one-year immutable cache. Each save keeps the replaced arrangement in `layout.<page>.versions` (10 kept); pictures no layout or version uses are deleted (after an hour's grace).
- Site-wide settings (`layout.global`): content width and spacing are the CSS variables `--page-max` / `--page-gap` (defaults in `globals.css`, overrides injected as `<style id="monochord-layout">`); use `max-w-(--page-max)` and `gap-(--page-gap)` instead of fixed values in page shells. Hidden tabs only leave the profile menu.

### Installed app

- `app/manifest.ts` makes the site installable (language of the visitor, colours of the owner's light theme, shortcuts to the tabs that aren't hidden; pure rules in `lib/web-manifest.ts`). Icons are `public/icons/*.png`, made from `app/icon.svg` by `scripts/build-app-icons.mjs`. **No service worker on purpose**: browsers don't need one to install, and cached pages would outlive a deploy.
- `<SystemBarColor>` keeps `<meta name="theme-color">` on the page's background when the visitor switches light / dark. The header's ⋯ menu (below `md`) shows "Install the app" only when the browser fired `beforeinstallprompt` (`components/layout/install-app.ts`).

### Public URL

- Anything that needs an absolute URL (canonical links, sitemap, robots, embeds, share cards) uses `siteUrl()` from `lib/site-url.ts`, which reads `SITE_URL` (then `AUTH_URL`, then localhost) at runtime so one Docker image serves any domain. Routes using it must render dynamically. Client code uses `window.location.origin`. No `NEXT_PUBLIC_*` variable is needed, and none should be added: it would be frozen into the image at build time. Never hard-code a domain.

---

## Cross-cutting conventions you must follow

### 1. Every artist / album / track name is a click target

Use the helpers in **[`lib/entity-links.ts`](./lib/entity-links.ts)**:

```ts
artistHref({ mbid, name })        // /artist/<mbid>  or  /artist/lookup?name=…
releaseGroupHref({ mbid, artist, title })   // …/release-group/<mbid>  or  lookup
recordingHref({ mbid, artist, title })      // …/recording/<mbid>      or  lookup
```

When an MBID is on hand → direct link. When it isn't → the helper falls through to a click-time **lookup route** (`/artist/lookup`, `/release-group/lookup`, `/recording/lookup`) that searches MusicBrainz and 302s to the canonical entity (with `/search?q=…` as the no-match fallback).

**Never render a name as plain text.** Don't write `recordingMbid ? <Link>…</Link> : t.title` — use the helper. The whole codebase has been swept for this; if you add a new surface, follow the pattern.

**Albums always link to release-GROUP, never to a release.** A release group is the abstract album entity ("Sgt. Pepper's"); a release is one specific edition (mono UK '67, stereo Japan '92, 50th-anniversary deluxe '17 — different MBIDs). Catalog data sources hand back both: MusicBrainz returns release-group MBIDs alongside release MBIDs, ListenBrainz feeds + LB Radio return release MBIDs only. Always group/normalize at the release-group level for click targets. When a data source only gives you a release MBID, look up the release group via `getRecordingMetadata` (LB) or `getRelease` (MB) — don't link to `/release/<mbid>` and "let the page resolve it." The only place `/release/<mbid>` is acceptable is the genuine fallback when the source has truly no release-group MBID even after lookup, which should be vanishingly rare. The release page itself exists for completeness and is reachable via "Other editions" lists.

### 2. Lookup-at-click *or* piggyback on the cover-art lookup — never N synchronous MB calls per render

MusicBrainz allows ≤ 1 request/second. **Never do N MB lookups per render** — that's how the Apple Music chart used to wedge for ~50s of streaming RSC. Two acceptable patterns:

**(a) Click-time lookup** — `releaseGroupHref({artist, title})`, `artistHref({name})`, `recordingHref({artist, title})` produce `/release-group/lookup?…` etc. The user's click triggers one server-side MB search + 302. Cheap on first paint, slightly slower on click.

**(b) Piggyback on the cover-art lookup** (the better choice anywhere `<LazyAlbumCover>` / `<LazyTrackCover>` is already firing). `/api/track-cover` returns `{ url, mbid }` — the resolved release-group MBID rides along with the cover URL at no extra MB cost. The lazy components expose this via an `onResolved({url, mbid})` callback. Capture it in a `useState` and swap the album href from the lookup fallback to a direct `/release-group/<mbid>` once it arrives.

```tsx
const [resolvedMbid, setResolvedMbid] = useState<string | null>(null);
const albumHref = resolvedMbid
  ? `/release-group/${resolvedMbid}`
  : releaseGroupHref({ artist, title });

<LazyAlbumCover
  artist={artist}
  album={title}
  alt={title}
  initialSrc={inlineCover}
  onResolved={({ mbid }) => mbid && setResolvedMbid(mbid)}
/>
```

**When to choose which:**
- Cover lookup is already firing for cover art (NACC, !earshot, Critical Darlings, Radio Rewinds, LB Sitewide fallback) → use (b). The MBID is a free byproduct. Surfaces that already pay the MB cost shouldn't pay it again on click.
- Cover lookup is **not** otherwise firing (Apple Music — ships its own artwork URL) → trade-off: opt into (b) only if the page's expected click-through rate justifies adding N MB calls per cold-cache page load. The Apple Music chart pages opted in (50 calls per cold visit, cached 1h, faster album clicks). For lower-engagement surfaces, (a) is fine.
- Source already supplies the MBID (LB sitewide top-release-groups, LB playlist tracks via `release_mbid`) → use the MBID directly, no lookup needed. Only fall through to (b) for the rare missing-MBID entry.

**Don't add (b) on top of (a) when LB already provides the MBID.** Pass the existing MBID into `*Href` and the helper returns a direct URL. The lookup-href fallback is for cases where neither the source nor the cover-resolver has produced an MBID yet.

### 3. Two tooltip primitives, intentionally

- **`<Tooltip>` / `<TooltipTrigger asChild>` / `<TooltipContent>`** (Radix-based, `components/ui/tooltip.tsx`) — used for **button-shaped triggers**: filter pills, CTAs, hover-fabs, inline play icons.
- **`<IconTooltip label="…">`** (CSS-only, `components/ui/icon-tooltip.tsx`) — used for **anchor-shaped triggers** in icon rows: external-link favicons, Odesli row, "+ Add sources" tile.

Why two? Radix's `<TooltipTrigger asChild>` slot-clone chain resolves to different element types under SSR vs client when a browser extension (ad-blockers, dark-readers, password managers) mutates anchor attributes. That tree-shape mismatch tears down the whole client tree. `IconTooltip` is pure CSS group-hover — no slot, no JS state, hydration-stable.

### 4. Breadcrumbs only when there's a real navigable hierarchy

- `/artist/<mbid>` → no breadcrumb (top of the entity tree).
- `/release-group/<mbid>` → `Artist › Album`.
- `/recording/<mbid>` → `Artist › Album › Track`.
- `/playlist/<mbid>` → `Creator › Playlists › <title>`.
- `/explore/recommended-{artists,tracks}` → `Explore › Recommended …`.

Decorative `Section › ThisPage` crumbs are removed across the app. Don't add them back.

### 5. Pure helpers used by both server and client live in `/lib`, never in `"use client"` files

If a server component (`async function Page(...)`) imports a function that lives in a file marked `"use client"`, Next will throw at runtime: *"Attempted to call X from the server but X is on the client."* Re-exporting the function from the client file doesn't help — Next tags any binding sourced from a client module as client-only.

**This applies to *every* export, not just functions.** Constants, label-lookup tables, type re-exports, single-line helpers — if it lives in a `"use client"` file, calling it from a server component throws. Don't be fooled into thinking "it's just a string lookup, it'll be fine." It won't.

**Rule:** any pure, side-effect-free helper or constant consumed on **both** sides of the boundary lives in a non-client module under `/lib`. The client component imports it from there too. See:
- `lib/familiarity.ts` — listen-count thresholds + label helpers used by the explore page server component AND `<FamiliaritySlider>`.
- `lib/entity-links.ts` — `artistHref`/`recordingHref`/`releaseGroupHref` builders used by every server-rendered list AND every client component.
- `lib/radio-modes.ts` — LB Radio mode wire-tokens + display labels used by the server-rendered Station Builder preset chips AND the client `<RadioModeSlider>`.

**Forcing-function:** when you build a new client component that exposes a `RadioMode`-style enum, a helper-from-value, or any preset/lookup table, put it in `/lib` from the start — even before you have a second consumer. The day you add a server-side preset chip / link helper / breadcrumb, you'll already be on the right side of the boundary.

**Transitive imports count too.** Server-only-ness propagates through every module you import, not just the one you typed `import "server-only"` into. If `lib/foo.ts` exports a pure helper *and* a function that imports `lib/clients/musicbrainz.ts` (which is `server-only`), then any client component importing `foo` — even just for the pure helper — pulls the whole chain into the browser bundle, and Next refuses to compile with "You're importing a module that depends on `server-only`."

The fix is to split the file: pure helpers stay client-safe (`lib/foo.ts`), server-only logic moves to a sibling that explicitly imports `server-only` (`lib/foo-server.ts`). Examples:
- `lib/lb-radio-prompt.ts` — `prettifyPrompt` (pure regex+string work, used by client chips).
- `lib/lb-radio-prompt-server.ts` — `resolveArtistNamesInPrompt` (uses `searchArtists` which is `server-only`).

If you find yourself adding `import "server-only"` to a module that already exports a pure helper, that's the signal to split.

**Props from server → client must be plain serializable values, not component references.** When a server component (`<SiteHeader>`, any `async` page) passes data into a client component (`<MainNav>`, `<RadioModeSlider>`), every prop crosses the RSC serialization boundary. **Plain JSON-ish data is fine; React elements (already-rendered JSX like `<Search />`) are fine; *component classes / function refs are not*.** Passing a Lucide icon as `icon: Search` will throw at runtime:

> *Only plain objects can be passed to Client Components from Server Components. Classes or other objects with methods are not supported.*  
> `{href: "/search", icon: {$$typeof: ..., render: ...}}`

**Fix:** pre-render the element on the server side and pass *the element*. The prop type is `React.ReactNode`, not `LucideIcon` / `ComponentType`.

```tsx
// ❌ Server passes a component class — breaks serialization
<MainNav extras={[{ label: "Search", icon: Search }]} />

// ✅ Server pre-renders the JSX; element serializes fine
<MainNav extras={[{ label: "Search", icon: <Search className="size-4" /> }]} />
```

Same rule applies to function props (callbacks), Map/Set instances, Date objects with custom prototypes, and class instances — none of those cross. Strings, numbers, plain objects, arrays, and JSX elements do.

### 6. Cover images always go through `<CoverArt>`, never raw `<Image>`

`<CoverArt>` has built-in `onError` swap-to-`Disc3`-placeholder, so a 404 from Cover Art Archive (which is *common* for older / niche releases) never paints the browser's broken-image glyph + alt text. Even when you have a known-good URL, use `<CoverArt>` — the consistency means a downstream API regression doesn't surface as broken images on your page.

`<CoverArt>` also handles the **300ms ease-out load fade**. So does `<LazyAlbumCover>` (full-bleed tiles), `<FadeInImage>` (drop-in for raw `<Image>` when CoverArt's shape doesn't fit — e.g. Apple Music's inline `artworkUrl`), and `<AvatarImage>` (artist / user avatars, fades in via `animate-in fade-in duration-300` since base-ui only mounts the `<img>` once loaded). Use one of these for **every async image surface** so the whole app's image swaps share the same calm motion vocabulary. Don't introduce raw `<Image>` for cover art / artwork without one of them wrapping it.

### 7. Never abbreviate ListenBrainz / MusicBrainz / MetaBrainz in user-facing copy

In code comments, identifiers, and internal docs, "MB" / "LB" are fine shorthand. **In any string a user could read** — page copy, headings, button labels, alt text, metadata titles, error messages, feature-flag descriptions — write the brand names out in full: **ListenBrainz**, **MusicBrainz**, **MetaBrainz**. New users have no idea what "LB Radio" or "the MB artist page" means; the friction is real.

Exceptions, both narrow:

- **MBID** is the canonical term for a MusicBrainz Identifier and appears that way in MetaBrainz's own docs. Leave it.
- **ISRC** / **ISWC** / **EAN** are industry standards, not abbreviations of our own. Leave them.

If you're tempted to write "LB" or "MB" anywhere a user could see it, expand it. If the sentence reads awkwardly with the full name twice, restructure rather than abbreviate.

### 8. Don't block first paint on slow lookups — paint placeholder, swap in

Wikidata image resolution (artists), MB recording-metadata (track covers), CAA URL resolution (radio rewind tracklists) all involve external round-trips that should never block initial render. The pattern:

1. Server component (or server fetch) returns the page with placeholder identifiers.
2. Client component paints a fast-rendering placeholder (DiceBear avatar, neutral muted square, Disc3 glyph).
3. After mount, client fires a fetch to the appropriate `/api/...` route.
4. On success, swap the placeholder for the real image, **and surface the resolved MBID** (rule #2 path b) so the row's links stop rounding-tripping through `/release-group/lookup` on click.

Example: `<LazyArtistAvatar>` paints a DiceBear placeholder, then swaps in the Wikidata / fanart.tv image from `/api/artist-image`. `<CoverArt>` falls back to the iTunes / Deezer catalog via `/api/album-cover` when Cover Art Archive has nothing.

### 9. CSS Grid tracks need explicit `min: 0` or they overflow on mobile

Bug class that bit us repeatedly: a long playlist title or annotation pushed cards past the viewport on mobile, even with `truncate` + `min-w-0` + `flex-1` correctly applied to the inner H3.

The cause is a CSS-spec default that's surprising:

- **`display: grid` with no `grid-template-columns`** falls back to a single auto-sized column. That column tries to size to its content's max-content.
- **Grid items default to `min-width: auto`** — they refuse to shrink below their content's *min-content* (= the longest unbreakable word). The track inherits this and refuses to shrink with them.
- **`grid-cols-[1fr_280px]`** has the same trap. Bare `1fr` is `minmax(auto, 1fr)`, and `auto` triggers the same min-content floor.

Result: a playlist card with a long title makes the grid track expand past the viewport, dragging every child along even though `truncate` is set up correctly inside.

**Rule:** every grid layout that renders user-supplied text needs `minmax(0, ...)` (or Tailwind's `grid-cols-N` shorthand which already wraps `minmax(0, 1fr)`) on every track that holds variable-width content.

```tsx
// ❌ Auto-sized track. Long content pushes the grid wider than viewport.
<div className="grid gap-3 md:grid-cols-2">

// ✅ Explicit single-column on mobile, two-column at md+.
<div className="grid grid-cols-1 gap-3 md:grid-cols-2">

// ❌ Bare `1fr` has min-width: auto by default.
<div className="grid lg:grid-cols-[1fr_280px]">

// ✅ minmax(0, 1fr) lets the track shrink past intrinsic content.
<div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px]">
```

Belt-and-suspenders helpers for cards that wrap variable-width content:

- **`min-w-0`** on flex containers that wrap a flex child with `truncate` (so the flex child can actually shrink below its min-content).
- **`overflow-hidden`** on the card's outer surface as a final cap — even if the inner layout misbehaves, content gets visually clipped at the card boundary instead of pushing the card past its column.

The mass fix landed in commit 611e2ba sweeps every page with this bug. **If you add a new grid layout that holds entity names, playlist titles, or any user-supplied text, follow the explicit-`minmax(0, ...)` pattern from the start.**

### 10. Every layout must work on mobile

Monochord is used as much on phones as on laptops. **No change ships without a mobile pass.** When you add or modify any layout, resize the viewport to <640px (or use the device toolbar) and confirm it doesn't overflow, stack weirdly, or hide content behind fixed chrome.

Concrete rules that cover the cases that have actually broken:

- **Flex rows that pack 3+ children must stack on small.** Default to `flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-6`. The user-page-header row originally packed avatar + name + follow + radio widget into one always-horizontal row and elbowed the username block on every viewport between phone and laptop.
- **Right-aligned widgets in a header row should never have a fixed width that exceeds their share of the container at common mobile widths.** `w-72 max-w-[80vw]` is fine; combined with a non-stacking flex row it isn't.
- **Absolute-positioned dropdowns / popovers need an explicit z-index that's actually in the Tailwind bundle.** `z-10`, `z-40`, `z-50` are emitted by default; one-offs like `z-30` may or may not survive a dev cache hiccup. If your panel ends up rendering behind sibling content, computed `z-index: auto` is the smoking gun. Stick to the emitted set unless you've verified.
- **Cap pill / chip widths or use `truncate` + `min-w-0`.** Long track / artist / playlist names are the common cause of mobile overflow. The on-air pill's lesson: `max-w-[220px]` (or any single-class width cap) is more robust than `hidden ... sm:inline-flex` gating because the latter relies on a class Tailwind may or may not have scanned.

If you can't actually preview at narrow widths in your environment, at minimum read the JSX and confirm every horizontal layout has either a stacking variant, a truncating child, or both.

### 11. Touch / coarse-pointer affordances

Every hover-revealed UI is invisible on touch. Tailwind 3.5+ gates `hover:` rules behind `(hover: hover)`, so `opacity-0 group-hover:opacity-100` patterns never fire on phones. The standard fix is the `pointer-coarse:` variant — same modifier the existing play family uses now:

```tsx
// Hover reveal (cursor only) + always-visible on touch
className="opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100"
// Bigger on touch so hit area clears the 44px tap-target floor
className="size-7 pointer-coarse:size-9"
```

Concrete rules:

- **Don't hide primary actions behind hover.** Play buttons, follow buttons, action menus, "+" tiles — anything actionable — must have a visible coarse-pointer fallback. 
- **Tap targets ≥ 44 CSS px on coarse pointers.** Use `pointer-coarse:size-9` / `pointer-coarse:size-11` to grow icon-only buttons. For tightly placed icons that can't grow visibly, expand the hit area via `pointer-coarse:before:absolute pointer-coarse:before:-inset-2`.
- **Tooltips don't replace labels on touch.** Hover-only `<Tooltip>` and `<IconTooltip>` are decorative on phones. Always set `aria-label` on the trigger so screen readers + voice control still work, and promote text out of the tooltip when the label carries actual user-facing info ("Listen along", platform names, etc.).
- **Hover-toggled disclosures must also support tap.** No "popover that only opens on hover" — Base UI menus and Radix dropdowns already handle both, but custom CSS-hover panels need an explicit click handler.
- **Don't lean on `cursor-pointer` for affordance.** Touch users never see cursors; if a thing isn't a `<button>` / `<a>`, it isn't keyboard-focusable either, which hurts both touch and a11y.
- **Inline links in dense text need touch-only padding + a font-size bump.** Anywhere multiple `<a>` elements sit on the same line separated by punctuation (the `Currently into: A, B & C` line on similar-users cards is the canonical case), give each link `inline-block pointer-coarse:px-1 pointer-coarse:py-1` so the tap zones stop butting against each other, and bump the line itself with `pointer-coarse:text-sm` (or a tier up) so individual letters aren't sub-thumb-tip. Desktop text-xs stays compact; coarse pointers get breathing room.
- **Cards can grow on coarse pointers.** Don't fight to keep a card the same height across pointer types — desktop benefits from density, touch benefits from generous tap targets, and the row layouts handle taller siblings fine. Adding `pointer-coarse:py-*` / bumping interior text size is preferable to cramming a 24px tap target onto a phone.
- **Reserve slots for streamed/conditional row content.** Anywhere a row has a Suspense'd or conditional element that may or may not appear (an `<OnAirIndicator>` only when the user is playing, a streamed favicon row that may resolve empty), wrap it in a fixed `min-h-[*] pointer-coarse:min-h-[*]` slot so the row's height doesn't reflow when the content arrives. Cards next to each other in a grid stay aligned; the user's eye doesn't jump as content streams in.

---

## Browser-extension hydration gotchas

Browser extensions some visitors run **mutates anchor attributes between SSR and hydration**. This has caused multiple subtle outage classes:

| Symptom | Cause | Fix |
|---|---|---|
| `<Link>` clicks become no-ops | Extension stamps anchor → React skips wiring `next/link`'s onClick | Use `<button onClick={router.push}>` for nav-style controls (filter pills do this) |
| Tooltip-wrapped anchors throw a hydration error and tear down the client tree | `<TooltipTrigger asChild>` Slot resolves differently on server vs client | Use `<IconTooltip>` (CSS-only) for anchor triggers |
| React duplicate-key warnings | MB sometimes returns the same release-group across pagination boundaries | `getArtistReleaseGroups` dedupes by MBID; member rows use composite keys (`mbid-begin-end-i`) |
| One bad anchor takes down a whole interactive region | Hydration error propagates up to the closest Suspense; client tree regenerates | Add `suppressHydrationWarning` on layout-chrome anchors / use `IconTooltip` for icon rows |
| Random dev-only CSS / runtime breakage (`SES Removing unpermitted intrinsics` in console) | A wallet extension (MetaMask / similar) injects SES, which strips `eval` / `Function`. Next 16 dev (Turbopack HMR + Tailwind v4 dev pipeline) uses both, so module / CSS hot updates partially fail. Production isn't affected — it ships pre-compiled. | Disable the extension or test in incognito; don't chase it as a code bug. |

`suppressHydrationWarning` only papers over **attribute / text** mismatches, not tree-shape mismatches. If the server emits a `<button>` and the client emits an `<a>` (which Radix `asChild` slot-cloning can do), suppressHydrationWarning won't help — restructure instead.

---

## Content-Security-Policy

`next.config.ts` ships an **enforcing** Content-Security-Policy via the `CSP` constant — full directive set (default-src / script-src / style-src / connect-src / img-src / font-src / frame-src / frame-ancestors / object-src / base-uri / form-action / upgrade-insecure-requests). The allowlist is inventoried from the codebase: every external host the app intentionally talks to (ListenBrainz, MusicBrainz, Wikidata, Wikipedia, Cover Art Archive, archive.org, DiceBear, iTunes / Deezer covers, Google s2 favicons) is named.

**When adding a new external API / image source / favicon CDN, extend the right CSP directive in `next.config.ts`** — otherwise the request gets blocked outright (no more report-only safety net) and the page silently misses content / functionality.

The smoke suite at `tests/e2e/` catches the gross-regression case (own-origin failures + console errors), so a missed allowlist that breaks rendering surfaces as a red CI run on the PR that introduced it. For a soft rollout when adding a particularly risky new directive, swap `key: "Content-Security-Policy"` to `key: "Content-Security-Policy-Report-Only"` for one deploy, walk the routes again, then re-flip.

---

## Sign-in

Three Auth.js providers (`auth.ts`): `password` (owner name + `ADMIN_PASSWORD`, which holds a scrypt hash from the wizard or a value from the environment; `lib/password.ts`, rules in `lib/password-rules.ts`), `listenbrainz` (paste the token; validate-token names the account) and, when `AUTH_MUSICBRAINZ_*` is set, MetaBrainz OAuth (`profile` scope only, no MusicBrainz access token kept). `/login` shows the password form when a password exists, the other two under "Other ways to sign in".

The setup wizard proves the owner's name with the token or with MetaBrainz (on a fresh instance with no owner, the `signIn` callback lets any MetaBrainz account in so the wizard can make it the owner; it is not the owner until `instance.json` names it), then asks for the password. `OWNER_USERNAME` (or `ADMIN_USERNAME`) + `ADMIN_PASSWORD` in the environment skip the wizard.

After setup or sign-in, the owner lands once on `/welcome` (theme preset, main colour swatches, adaptive colours, then the overview layout) until `finishOnboardingAction()` sets the `onboarding.done` setting.

### Main colour and adaptive colours

The default primary is the logo violet `#9d7bff` (`MONOCHORD_ACCENT`), mirrored in `globals.css` and `DEFAULT_LIGHT` / `DEFAULT_DARK`. `<AccentSwatches>` shows `ACCENT_SWATCHES` as round dots split on the diagonal (light primary top-left, dark bottom-right, from `accentPreview()`). The `appearance` setting (`lib/appearance.ts`) holds `adaptive`: when on, the artist page's charts use the artist's own colour (`artistChartColor()`), else `var(--primary)`.

---

## Render resilience: fetch timeouts, fail-open deps, first paint

Hard-won from a run of "page stuck on its skeleton" / intermittent-503 incidents. These recur — internalize them.

**1. Every outbound `fetch` MUST have a timeout — use `fetchWithTimeout` (`lib/fetch-timeout.ts`).** A bare `await fetch()` with no timeout can hang forever when the upstream is slow. In a server-component render path (directly or inside a Suspense boundary) that hang wedges the *whole* render — the page sits on its skeleton, and on CDN-cached routes the origin render never completes. **`try/catch` does NOT save you: a hang is never a rejection**, so `.catch(() => fallback)` only rescues real errors. This bit three times in one session — MusicBrainz, ListenBrainz, Odesli — each as a stuck skeleton / "Connection closed" until the client got a timeout. Every client routes through `fetchWithTimeout` (8s default) except `mbFetch` (8s inline) and the ListenBrainz client (see "Calling ListenBrainz"), which have their own. New external client → `fetchWithTimeout`, never a raw `fetch`.

**2. Per-request external deps MUST fail open.** The proxy (`proxy.ts`) runs `checkRateLimit` on every non-prefetch page request. A limiter that throws would crash the proxy → 5xx → "Connection closed" → stuck skeleton, so `checkRateLimit` and the JSON cache reads catch-and-allow. Any new per-request storage read: catch, return the permissive default. A limiter or cache going down must never take the app down with it.

**3. The MusicBrainz throttle (1 req/sec) and the ListenBrainz gate are PER INSTANCE — no cross-instance coordination.** Running several replicas would multiply the upstream rate, so Monochord runs one instance. `mbFetch` honors `Retry-After` and retries once before surfacing the rate-limit page. Practical consequence: entity pages that fan out many MB calls serialize through this queue, so **sequential awaits before first paint are expensive** (≈≥1s each). Hence #4.

**4. Don't block first paint on slow/serialized data — split Suspense, stream the rest.** Reference: `app/(app)/release-group/[mbid]/page.tsx`. `AlbumBody` awaits ONLY `getReleaseGroup`, renders the header, and hands `getRelease` + the artist-recordings fetch to Suspense'd children as **unawaited promises** (so they run concurrently and stream in). Cover art renders even in the skeleton — `caaReleaseGroupUrl(mbid)` is derived from the mbid (no fetch). Viewer-agnostic slow/hang-prone data (listener stats, reviews) lives in **lazy client islands** backed by **CDN-cacheable** API routes (`/api/<entity>/[mbid]/listeners`, `.../reviews`; generalized island `components/achordion/entity-listener-stats.tsx`), keeping the rate-limited LB/MB calls off the cached render path entirely. This is also the auth-gated-content pattern (see "Auth-gated content on edge-cached routes").

**5. `prefetch={false}` on dense entity-link grids.** Next prefetches every visible `<Link>` on viewport entry. A dense page can fire 150+ RSC requests in one wave, and a failed prefetch on the link you clicked makes soft navigation silently no-op. Dense grids (`discography`, `top-tracks-list`, `top-artists-list`, `top-albums-grid`, …) set `prefetch={false}` on their `<Link>`s. Never prefetch high-cardinality grid links.

**6. `<CoverArt>` rides out transient Cover Art Archive failures.** CAA 302-redirects to individually-flaky archive.org storage nodes; `<CoverArt>` retries once (cache-busted, re-resolving the redirect to a fresh node) before the Disc3 placeholder. Don't simplify that away.

**7. Playlist cards show the CREATED date, not `last_modified_at`.** A client sync that edits playlists in place bumps `last_modified_at`; showing that on the card made a library-wide sync look like every playlist's creation date reset. `playlist-card.tsx` prefers `p.date` (created, stable), matching the detail page.

---

## API route caching pattern

For routes that resolve identifiers via expensive external calls (`/api/track-cover`, `/api/artist-image`), the cache stack is layered:

1. **Next data cache** (server, all users) — set by `mbFetch` and the picture clients via `next: { revalidate, tags }`. Persistent per deployment. ListenBrainz reads have their own cache (see "Calling ListenBrainz").
2. **Browser cache** — set by `Cache-Control: public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400` on the route response. Returning visitors get instant covers from disk for an hour, plus a 24h stale-while-revalidate window where the cached value paints immediately and the server quietly refreshes.

Together: a cover-art URL resolves once per (artist, album) pair globally, and once per browser tab per hour. Cover-art URLs are essentially immutable once known, so a 24h cache is safe.

### Mutating actions must `revalidatePath` pages and API routes

Emptying the client's cache (`forgetListenBrainzUser`) is not enough when an action changes data shown by a page AND an API route. A route's HTTP **response** can also live in two places it doesn't reach:

1. **Any HTTP cache in front of the app** (a reverse proxy or browser honoring `Cache-Control: public, s-maxage=N`) can serve a stale copy of the same URL for up to `s-maxage` seconds after a mutation.
2. **The RSC payload cache** on the client — set per route segment when Next ships a server-rendered page. Without a path-level revalidation, navigating back to the page after a mutation serves a stale render.

Reference implementation: `revalidateOwner()` in `app/(app)/track/actions.ts`.

Rule of thumb: every URL that surfaces the mutated data should be in the `revalidatePath` list. Skipping the API-route paths is the easy miss — they don't show up in `git grep` for the page route.

---

## MusicBrainz client patterns

`lib/clients/musicbrainz.ts` exposes Zod-validated, cache-tagged fetchers. A few patterns to know:

- **`mbFetch`** is the rate-limited fetch wrapper (1 req/sec). Always use it, never raw `fetch` against `musicbrainz.org`.
- **`partitionArtistRelations({ relations })`** splits `url-rels` from `artist-rels`, used everywhere.
- **`categorizeLinks(urls)`** further splits url-rels into `streaming` / `social` / `other`. Filters dead hosts (Google+, Rdio, Vine, Grooveshark, etc. — see `DEAD_HOST_FRAGMENTS`) at the data layer so they never reach any sidebar / row. Streaming goes in the favicon row; other goes in the sidebar's "Other Links."
- **`pickCanonicalRelease(rg)`** picks the **XW (worldwide) release first**, then earliest. MB editors conventionally attach Spotify/Apple url-rels to the XW release because those links apply globally — the album page merges url-rels from both the rg and the canonical release.
- **`searchArtists` / `searchReleaseGroups` / `searchRecordings`** power the lookup routes; quote the name to bias toward exact-phrase matches.
- **`bucketDiscography(groups)`** filters out non-studio secondary types (Compilation, Live, Remix, Soundtrack, Demo, Audio drama, Spokenword, Interview, DJ-mix) and groups Albums / EPs / Singles. Mixtape/Street is deliberately NOT filtered — mixtapes are a first-class released format in hip-hop/rap (see #82). The artist page combines Album + EP into a synthetic "Studio" bucket sorted by date for the "Albums + EPs" filter, with `<ReleaseTypeChip>` overlays so users can tell formats apart.

### Streaming favicon row — priority + URL canonicalization

`<ExternalLinks>` (and `<OdesliLinks>`) sort streaming favicons by an explicit priority list: **Bandcamp → Spotify → Apple Music → Tidal → Qobuz → SoundCloud → YouTube Music → YouTube → everything else**. Defined in `STREAMING_HOST_PRIORITY` (`components/achordion/external-links.tsx`). When extending, update both files.

The `href` rendered for Apple Music / iTunes / Spotify URLs is run through `normalizeStreamingUrl`, which strips the country / `intl-XX` path segment so the user's geo gets routed correctly by the destination service rather than getting forced into whichever store the MB editor used.

Favicon hosts are normalized through `faviconUrl(host)` / `faviconHost(host)` in `lib/favicon.ts` — currently rewrites `<artist>.bandcamp.com` to `bandcamp.com` so artist subdomains always show the canonical Bandcamp orange-dot favicon instead of whatever (or nothing) each artist has configured. Add new rewrite rules to `FAVICON_HOST_REWRITES` if other tenant-subdomain services join the row.

`<IconTooltip>` shows the friendly site name (X for twitter.com / x.com, MusicBrainz for musicbrainz.org, etc.).

---

## Hydration-stable timestamp rendering

Anything that displays "X ago" / "in Xm" implicitly reads `Date.now()` during render. Server-side and client-side renders that straddle a minute / hour boundary produce different strings, which React 19 / Next 16 surface as a recoverable error.

Use **`<RelativeTime value={unixSeconds} />`** (or `<RelativeTime asTime />` for a `<time dateTime=...>` wrapper) from `components/achordion/relative-time.tsx`. The component sets `suppressHydrationWarning` on the rendered element. The absolute `dateTime` / `value` is the source of truth; the visible client-rendered string is the more accurate one anyway.

For mixed text where the relative time is one of several children of a single parent ("· pinned 2h ago · expires in 4d"), put `suppressHydrationWarning` on the parent span instead of wrapping each call individually.

The pure helpers `relativeTime(unixSeconds)` and `relativeFromNow(unixSeconds)` (the past + future variant) are exported from the same module if you need the string for an `aria-label` / tooltip.

---

## Page loading skeletons (`loading.tsx`)

Two layers of loading state, distinct purposes:

1. **Route-level `loading.tsx`** — fires during cross-page soft navigation while the destination's RSC is resolving. Without it, the previous page's content stays mounted until the new RSC is fully ready. Living examples: `app/(app)/loading.tsx` (generic catch-all), plus per-route overrides for entity pages (artist / release-group / recording / playlist) and the user profile (`/user/[name]/loading.tsx`, which inherits to all sub-routes by default).
2. **In-page `<Suspense fallback={...}>`** — fires during the streaming render of a single page (initial direct-arrival load). Lets the page shell paint while async server components inside resolve.

When adding a new route, decide:
- If the route's body is mostly one async block, the in-page `<Suspense>` may not be necessary — `loading.tsx` covers it.
- If the page header can paint instantly while different sections stream in independently (artist hero + Suspense'd discography + Suspense'd similar artists), keep the in-page Suspense. `loading.tsx` covers the cross-page navigation gap; Suspense covers the streaming inside the page.

The generic `(app)/loading.tsx` catches every (app) route that doesn't ship its own — start there. Add a per-route override only when the generic shape (eyebrow + title + 8-row list) feels jarring against the real layout.

---

## Entity-page header convention

Artist / album / track pages share one component tree:

- **`<PageHeader>`** for the structural shell — `breadcrumbs`, `eyebrow`, `title`, `description`, `leading` (cover or avatar), `afterTitle` (action row), `actions` (right-justified slot).
- **`<EntityHeaderStats>`** in the `actions` slot for the listens / listeners "big numbers stacked over uppercase eyebrow labels" treatment. Single source of truth for that block — three pages used to define it inline as duplicate JSX.
- **Cover / avatar** wrapped in a `group relative aspect-square overflow-hidden rounded-md` container.
- **Action row in `afterTitle`** carries `<TrackActionsMenuSlot>` / `<TrackListActionsMenu>` (overflow ⋮), `<StreamingLinksRow>` (favicons), and `<EmbedShareButton>` (track / album only). All three share one row directly under the byline.
- **Tags + page-level actions** render BELOW `<PageHeader>` in a sibling row — `<TagChips>` left, no longer flush with the embed button (the embed button moved into the favicons row).

When adding a new entity page, copy the pattern from `app/(app)/recording/[mbid]/page.tsx` — it's the most current reference.

---

## Dynamic Open Graph / Twitter cards

**Profile pages and share cards** don't use file-based `opengraph-image`: a file-based image would beat the per-card image set in metadata. Their PNGs come from route handlers, `/og/<page>.png` (`overview`, `listens`, `stats`, `loves`, `relations`: the map itself, see "Relations page") and `/og/card/<card>.png?period=`, both rendered by `profileOgImage()` (`lib/og-profile.tsx`, numbers from the history via `lib/share-data.ts`, never throws). Each profile page sets them through `profileMetadata(page, searchParams)` (`lib/profile-metadata.ts`): a shared link with a valid `?card=` gets that card's image. The root layout points at `/og/overview.png`.

Every entity route ships a colocated `opengraph-image.tsx` next to its `page.tsx` — `app/(app)/artist/[mbid]/opengraph-image.tsx`, `…/release-group/[mbid]/…`, `…/recording/[mbid]/…`, `…/playlist/[mbid]/…`, `…/user/[name]/…`. Next renders these into PNGs via `next/og`'s `ImageResponse` and auto-injects them into the page's `<meta property="og:image">` tag at build/render time.

**Edge-sandbox constraints** apply to every file:
- Inline styles only — no Tailwind classes.
- No `server-only` imports inside the OG file. The helpers it calls (LB / MB clients, the bsky display helper, `caaReleaseUrl`) are fine because they don't pull in `server-only` themselves; double-check before importing anything new.
- Plain `<img>` is correct — the linter's `@next/next/no-img-element` doesn't apply inside ImageResponse JSX, and `next/image` won't compile in this sandbox.
- CAA URLs that 307-redirect to archive.org work fine; `ImageResponse` follows redirects.
- MusicBrainz / ListenBrainz failures must fall through to a generic Monochord-branded card — never throw. Scrapers always need a valid PNG.

**Per-page openGraph metadata** is separate from the image and MUST be set in `generateMetadata` on each entity page. The root layout sets a static `openGraph.title = "Monochord"` that otherwise leaks to every page — Meta then dedupe-caches "no preview" across the whole site. Each entity page returns:

```ts
return {
  title,
  description,
  openGraph: { title, description, type: "music.song" | "music.album" | "profile" | "music.playlist" },
  twitter: { card: "summary_large_image" as const, title, description },
};
```

`og:type` choice matters for Meta's richer-card categorization: `music.song` for recordings, `music.album` for release-groups, `profile` for artists + users, `music.playlist` for playlists. Twitter inherits `summary_large_image` from the root but each page still sets `twitter.title` + `twitter.description` for distinct cache entries per URL.

**Link-preview crawler allowlist** is symbiotic across two files:
- `app/robots.ts` has an explicit `allow: /` rule listing every preview UA (facebookexternalhit, Facebot, Twitterbot, LinkedInBot, Slackbot, Discordbot, Bluesky Cardyb, Mastodon, WhatsApp, TelegramBot, Pinterest, redditbot). These overrides win over the wildcard `disallow: /recording/` etc. because robots.txt rule-matching is most-specific-UA-wins.
- `proxy.ts` mirrors the same set in an `ALLOWLIST_UA` regex that short-circuits at the top of the proxy, ahead of the scraper user-agent block and the rate limit, so a known preview crawler is never refused.

When adding a new entity route that should be shareable, check **both** files have the UA list intact and add the new `opengraph-image.tsx` + `generateMetadata` openGraph block alongside the page.

---

## Embed widgets

Iframe-friendly widgets at `/embed/track/<mbid>` (180px) and `/embed/album/<mbid>` (260px). Designed for third-party pages — no site nav, no auth, identical HTML for every visitor so the response is safe to edge-cache.

- **CSP exception** at `/embed/:path*` in `next.config.ts` swaps `frame-ancestors 'self'` for `frame-ancestors *`. Other security headers still apply.
- **Both widgets render on the server** with no client island: iframe context favors no-JS rendering.
- **Native `title=` tooltips** on favicons (not the popover `<IconTooltip>`) because popover tooltips clip at the iframe boundary. CSS-only label spans positioned `bottom-full` are the alternative pattern when we want richer copy (album embed uses this above the favicons; track embed uses native title).
- **Album embed has a `<details>` accordion** with the full tracklist. Pure HTML, no JS hydration cost.
- **Title / album links use `target="_top"`** so clicking from inside an iframe breaks out to `<SITE_URL>/<entity>/<mbid>` rather than navigating inside the iframe.

`<EmbedShareButton entity="track|album" mbid={...} />` is the in-app affordance that shows the copy-ready iframe snippet (see `components/achordion/embed-share-button.tsx`). Lives in the `afterTitle` row on entity pages alongside the streaming favicons.

---

### Share button and card embeds

`lib/share.ts` (pure, tested) owns every share id and URL: `SHARE_PAGES`, `SHARE_CARDS` (which cards exist and whether they take a period), `SHARE_PERIODS` (`30d`, `90d`, `1y` = current month + 11 before, `all`), embed themes (`light` / `dark` / `auto`) and sizes, and the builders `shareLink`, `embedSrc`, `ogImagePath`, `iframeCode`. Add a shareable card there first.

- `<PageShareButton>` sits at the end of the profile tabs; `<CardShareButton card name>` goes in an `<OverviewCard share>` slot. Both open one dialog (`components/achordion/share-button.tsx`; bottom sheet on mobile): copy link, native share, download image, and, for cards, the embed code with a live preview.
- `/embed/card/<card>?period=&theme=` is a server-rendered, no-JS widget built from the cached history only. Links use `target="_top"` and absolute `siteUrl()` URLs. It is `noindex`.

## File map (where things live)

- `app/(app)/(profil)/` — owner profile: overview (`/`), `/listens`, `/stats`, `/loves`.
- `app/(app)/{artist,release-group,recording,release}/` — read-only catalog pages.
- `app/{artist,recording,release-group}/lookup/route.ts` — click-time name → MBID resolvers (MusicBrainz search as the no-match fallback).
- `app/embed/` — iframe widgets (`/embed/card/*` for profile cards). `app/og/` — profile share images. `app/api/` — cover / image lookups, entity listener counts, the owner's now-playing and recent listens.
- `lib/clients/` — MusicBrainz, ListenBrainz, Cover Art Archive, Wikidata, Wikipedia, fanart.tv clients.
- `lib/i18n/`, `i18n/request.ts`, `messages/` — languages.
- `lib/entity-links.ts` — **the** way to render a name as a link.
- `components/achordion/` — application components (folder name kept from the fork). `components/layout/` — header, footer, wordmark, theme toggle. `components/ui/` — shadcn primitives.

---

## Codebase smells / things to never do

1. **Don't add `<Link>` for nav-style controls that have to work despite extensions.** Use `<button onClick={router.push}>` (see filter-pills.tsx).
2. **Don't render an artist/album/track name as plain text** — even in fallback branches. Use the helpers.
3. **Don't `<TooltipTrigger asChild>` an `<a>`** — use `<IconTooltip>`. Other element types are fine.
4. **Don't fetch MB at render time per-row.** Use lookup routes.
5. **Don't reach for native browser `title=` tooltips** unless you genuinely have no other option. Both tooltip primitives are available; pick the right one.
6. **Don't bypass `mbFetch`** for MusicBrainz calls — the rate limit is real, and the cache tags matter.
7. **Don't render `relativeTime(...)` directly inline.** Use `<RelativeTime value={...} />` so the SSR/CSR clock-drift mismatch gets `suppressHydrationWarning` automatically. Mixed-text parents can take `suppressHydrationWarning` directly if there are multiple relative-time children.
8. **Don't render listens / listeners stats inline.** Use `<EntityHeaderStats totalListens totalListeners />` from `components/achordion/entity-header-stats.tsx` — three pages used to define duplicate copies of the block.
9. **Don't `await fetch()` a third party without a timeout.** Use `fetchWithTimeout` (`lib/fetch-timeout.ts`) / `mbFetch` / `lbFetch`. A hang in a render path wedges the page and `.catch()` won't save you — see "Render resilience" above.
10. **Don't let a per-request cache / storage read throw uncaught** (especially in the proxy / `proxy.ts`). Catch and return the permissive default — fail open.
11. **Don't prefetch high-cardinality grid links.** Dense entity-link grids set `prefetch={false}`; an un-throttled prefetch wave floods the server with RSC requests and silently breaks navigation.
12. **Don't add a sequential `await` of slow/serialized data ahead of an entity page's first paint.** Await only the minimal blocking fetch, stream the rest via Suspense + unawaited promises (release-group page is the reference).

---

## Workflow notes

- `npm run dev` for local. **Both dev AND the production build use webpack, not Turbopack.** See the next subsection for the why.
- **Typecheck before committing:** `npx --no-install tsc --noEmit`. The project ships TS strict.
- **Lint:** `npx --no-install eslint <files>`.
- **Smoke tests:** `npm run e2e` runs the Playwright suite under `tests/e2e/` against a fresh `next build && next start` boot. The same suite runs against an arbitrary deployment via `E2E_BASE_URL=https://… npm run e2e` (skips the local web server). **The suite never calls ListenBrainz or MusicBrainz**: `playwright.config.ts` starts `tests/stand-in/server.mjs`, which answers with invented listens and the `STABLE_MBIDS`; a new page or call needs its answer added there. `E2E_LIVE=1` uses the real services. CI runs it on every PR + push to main via `.github/workflows/e2e.yml`. Coverage is intentionally a small surface area: the profile pages, one canonical artist/release-group/recording, the French interface, and the utility routes (robots, sitemap, OG image, auth providers). Add to it when you find a regression class the existing specs would have caught.
- Commits follow a focused-and-themed style — see `git log --oneline` for the cadence. Subject lines describe what the user-facing change does, not the implementation.
- Do not amend commits unless explicitly requested.
- Production deploy is a Docker standalone build (see `Dockerfile` and the README). Nothing is deployed without the owner's explicit go-ahead.
- Unit tests: `npm run test:unit` (`node --test`, files named `lib/**/*.test.ts`).

### Why both dev and the prod build run webpack, not Turbopack

There are **two independent** Turbopack-on-Next-16 problems behind this. Either one alone justifies the `--webpack` flag; together they make it non-negotiable for now.

**Problem 1 — dev-cache class drop (affects `next dev`).** Turbopack + Tailwind v4 + Next 16 had a recurring dev-cache class drop: a fresh utility (`sm:inline-flex`, `z-30`, `max-w-[24ch]`, `lg:grid-cols-[minmax(0,1fr)_280px]`, etc.) would be missing from the served CSS even though the class string was right there in the TSX file. Symptom: ships fine in production, broken on localhost. Fixing each occurrence cost a stop-server / `rm -rf .next` / restart cycle, and that *still* didn't always evict the bad scan state.

**Problem 2 — dead RSC chunk references (affects `next build`).** The Turbopack *production* build emitted dead chunk references: the streamed RSC payload told React to load a chunk filename (e.g. `0y_u54ge.f3ju.js`) that the bundler never wrote to disk on **any** deployment. The browser 404s the chunk (served as `text/plain`, so also "Refused to execute script" + CORB noise), React's loader retries with exponential backoff, and page hydration stalls ~7s before falling through. This was misdiagnosed twice as a server-only type-import leak and then as Vercel deploy skew — it is neither. Confirmed by curling the failing chunk against every recent deployment ID (404 everywhere, including the deploy that served the HTML; Skew Protection was already on). The `turbopack-*.js` runtime chunk in the page source was the tell that the prod artifact was Turbopack-built.

The fixes, together:

1. **`npm run dev` uses `--webpack`** and **`npm run build` uses `--webpack`.** `npm run dev:turbo` / `npm run build:turbo` stay wired up for testing whether a future Next release has fixed either bug — when both are confirmed fixed upstream, flip `build`/`dev` back to Turbopack for the faster builds. Trade-off today: webpack prod builds take ~2-3× longer (~1m vs ~40s), which is an easy trade against 7-second user hydration stalls.
2. **`globals.css` pins `@source "../app"`, `@source "../components"`, `@source "../lib"`.** Default Tailwind v4 source detection is heuristic-based and would occasionally miss edits; explicit paths force a deterministic scan tree (helps Problem 1).

**Gotcha when flipping the build flag:** Turbopack's build was *not* running the same route-type check webpack does. The switch surfaced a latent error — `app/api/search/route.ts` exported a helper (`parseSearchQuery`) alongside its `GET` handler, which makes the file fail Next's "Route does not match the required types" check under webpack. `route.ts` files may only export route handlers (`GET`/`POST`/…) and known route config; move any helper to a sibling module (or unexport it if only used in-file). If you re-enable Turbopack later and then switch back, watch for this class of error reappearing.

If you ever hit the **dev** class-drop symptom again on webpack:

1. Stop the dev server.
2. `rm -rf .next` (plus `.turbo` and `node_modules/.cache` if either exists).
3. Restart.
4. Hard-reload the browser.
