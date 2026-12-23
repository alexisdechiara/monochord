---
paths:
  - "app/**/*.tsx"
  - "components/**/*.tsx"
---

# Interface

## Names, links and covers

- **Every artist, album and track name is a link**, built with `artistHref`, `releaseGroupHref` or `recordingHref` (`lib/entity-links.ts`). With an MBID they link straight to the page; without one they fall back to a click-time lookup route (`/artist/lookup`, `/release-group/lookup`, `/recording/lookup`) that searches MusicBrainz and redirects. Don't branch on the MBID yourself and leave plain text in the other case.
- **Albums link to the release group, not to a release.** A release is one edition, and the same album has many. When a source only gives a release MBID, find the group with `getRecordingMetadata` (ListenBrainz) or `getRelease` (MusicBrainz). `/release/<mbid>` is for the "Other editions" list, or when no group exists.
- **Don't look rows up in MusicBrainz while rendering**: it allows one request a second, so N rows mean N seconds. Pass the MBID the source already gives, else let the lookup route do it on click.
- **Covers go through `<CoverArt>`**, artist photos through `<LazyArtistAvatar>` or `<ArtistAvatar>`, never a raw `<Image>` or `<img>`: they handle the common 404s, the fallback pictures and the shared 300 ms fade.
- `prefetch={false}` on `<Link>`s in dense grids (discography, tops, lists): 150 prefetches at once flood the server, and a failed one makes the click do nothing.

## Entity pages

Artist, album and track pages share `<PageHeader>`; copy `app/(app)/recording/[mbid]/page.tsx` for a new one.

- `leading` holds the cover or avatar in a `group relative aspect-square overflow-hidden rounded-md` box. `afterTitle` holds the action row: `<TrackActionsMenuSlot>`, the favicons and `<EmbedShareButton>` (track and album only). `actions` holds `<EntityHeaderStats>`, the only place that draws the listens / listeners block. `<TagChips>` goes below the header.
- Breadcrumbs only for a real hierarchy: none on an artist, `Artist › Album`, `Artist › Album › Track`. No decorative `Section › ThisPage`.

## Tooltips

Button-shaped triggers use `<Tooltip>` (Radix); links use `<IconTooltip>` (CSS only). Radix's `asChild` on an `<a>` can render a different tree on the server and the client when an extension edits the link, which tears down the whole client tree. Avoid the native `title=` except in embeds.

## Narrow screens

Monochord is used as much on phones as on laptops: check every layout change below 640 px.

- **Grid tracks that hold names need `minmax(0, …)`**: write `grid grid-cols-1 md:grid-cols-2`, or `lg:grid-cols-[minmax(0,1fr)_280px]`. A bare `grid` or `1fr` can't shrink below its longest word, so a long title pushes the page wider than the screen even with `truncate`.
- Put `min-w-0` on the flex parent of a truncated child, and `overflow-hidden` on the card.
- Rows of three or more items stack: `flex flex-col items-start gap-4 sm:flex-row sm:items-center`.
- Give popovers a `z-10`, `z-40` or `z-50`.

## Touch

- Tailwind v4 only applies `hover:` on devices that can hover: anything revealed on hover also needs `pointer-coarse:opacity-100`. Never hide a main action behind hover.
- Tap targets are 44 px or more: `pointer-coarse:size-11`, or a larger hit area with `pointer-coarse:before:absolute pointer-coarse:before:-inset-2`. Cards may grow on touch.
- A tooltip is not a label on touch: set `aria-label` on the trigger, and write the text out when it carries information.
- Panels that open on hover must also open on tap. Clickable things are `<button>` or `<a>`.
- Several links on one line of small text: `inline-block pointer-coarse:px-1 pointer-coarse:py-1`, and `pointer-coarse:text-sm` on the line.
- Content that may or may not arrive gets a slot with a fixed `min-h`, so the row doesn't move.

## Hydration and browser extensions

Browser extensions some visitors run **mutates anchor attributes between SSR and hydration**. This has caused multiple subtle outage classes:

| Symptom | Cause | Fix |
|---|---|---|
| `<Link>` clicks become no-ops | Extension stamps anchor → React skips wiring `next/link`'s onClick | Use `<button onClick={router.push}>` for nav-style controls (filter pills do this) |
| Tooltip-wrapped anchors throw a hydration error and tear down the client tree | `<TooltipTrigger asChild>` Slot resolves differently on server vs client | Use `<IconTooltip>` (CSS-only) for anchor triggers |
| React duplicate-key warnings | MB sometimes returns the same release-group across pagination boundaries | `getArtistReleaseGroups` dedupes by MBID; member rows use composite keys (`mbid-begin-end-i`) |
| One bad anchor takes down a whole interactive region | Hydration error propagates up to the closest Suspense; client tree regenerates | Add `suppressHydrationWarning` on layout-chrome anchors / use `IconTooltip` for icon rows |
| Random dev-only CSS / runtime breakage (`SES Removing unpermitted intrinsics` in console) | A wallet extension (MetaMask / similar) injects SES, which strips `eval` / `Function`. Next 16 dev (Turbopack HMR + Tailwind v4 dev pipeline) uses both, so module / CSS hot updates partially fail. Production isn't affected — it ships pre-compiled. | Disable the extension or test in incognito; don't chase it as a code bug. |

`suppressHydrationWarning` only papers over **attribute / text** mismatches, not tree-shape mismatches. If the server emits a `<button>` and the client emits an `<a>` (which Radix `asChild` slot-cloning can do), suppressHydrationWarning won't help — restructure instead.

## Relative times

Anything that displays "X ago" / "in Xm" implicitly reads `Date.now()` during render. Server-side and client-side renders that straddle a minute / hour boundary produce different strings, which React 19 / Next 16 surface as a recoverable error.

Use **`<RelativeTime value={unixSeconds} />`** (or `<RelativeTime asTime />` for a `<time dateTime=...>` wrapper) from `components/achordion/relative-time.tsx`. The component sets `suppressHydrationWarning` on the rendered element. The absolute `dateTime` / `value` is the source of truth; the visible client-rendered string is the more accurate one anyway.

For mixed text where the relative time is one of several children of a single parent ("· pinned 2h ago · expires in 4d"), put `suppressHydrationWarning` on the parent span instead of wrapping each call individually.

The pure helper `relativeTime(unixSeconds, locale)` is exported from the same module for an `aria-label` or a tooltip.

## Bottom navigation (phones)

- Below `md`, `<BottomNav>` (`components/layout/bottom-nav.tsx`, mounted in `app/(app)/layout.tsx`) holds the profile's pages on every page of the app. It reads `PROFILE_TABS` (`lib/profile-tabs.ts`) like the desktop tabs, and leaves out the hidden ones.
- `--bottom-nav` (`globals.css`) is its height with the phone's safe area, `0rem` from `md`. Anything fixed or sticky at the bottom of the page must sit above it: the footer pads by it, notifications are offset by it. Dialogs and the full-screen map (`z-50`) cover it.
