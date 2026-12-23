---
paths:
  - "app/og/**"
  - "app/embed/**"
  - "app/robots.ts"
  - "app/sitemap.ts"
  - "app/**/opengraph-image.tsx"
  - "app/_og-brand.tsx"
  - "lib/og-*"
  - "lib/share*"
  - "lib/profile-metadata.ts"
  - "lib/site-url.ts"
  - "components/achordion/share-button.tsx"
  - "components/achordion/embed-share-button.tsx"
---

# Sharing: preview cards and embeds

## Open Graph and Twitter cards

**Profile pages and share cards** don't use file-based `opengraph-image`: a file-based image would beat the per-card image set in metadata. Their PNGs come from route handlers, `/og/<page>.png` (`overview`, `listens`, `stats`, `loves`, `relations`: the map itself, see `.claude/rules/relations-map.md`) and `/og/card/<card>.png?period=`, both rendered by `profileOgImage()` (`lib/og-profile.tsx`, numbers from the history via `lib/share-data.ts`, never throws). Each profile page sets them through `profileMetadata(page, searchParams)` (`lib/profile-metadata.ts`): a shared link with a valid `?card=` gets that card's image. The root layout points at `/og/overview.png`.

The artist, album and track routes ship a colocated `opengraph-image.tsx` next to their `page.tsx`. Next renders these into PNGs via `next/og`'s `ImageResponse` and auto-injects them into the page's `<meta property="og:image">` tag at build/render time.

**Edge-sandbox constraints** apply to every file:
- Inline styles only — no Tailwind classes.
- No `server-only` imports inside the OG file. The helpers it calls (LB / MB clients, `caaReleaseUrl`) are fine because they don't pull in `server-only` themselves; double-check before importing anything new.
- Plain `<img>` is correct — the linter's `@next/next/no-img-element` doesn't apply inside ImageResponse JSX, and `next/image` won't compile in this sandbox.
- CAA URLs that 307-redirect to archive.org work fine; `ImageResponse` follows redirects.
- MusicBrainz / ListenBrainz failures must fall through to a generic Monochord-branded card — never throw. Scrapers always need a valid PNG.

**Per-page openGraph metadata** is separate from the image and MUST be set in `generateMetadata` on each entity page. The root layout sets a static `openGraph.title = "Monochord"` that otherwise leaks to every page — Meta then dedupe-caches "no preview" across the whole site. Each entity page returns:

```ts
return {
  title,
  description,
  openGraph: { title, description, type: "music.song" | "music.album" | "profile" },
  twitter: { card: "summary_large_image" as const, title, description },
};
```

`og:type` choice matters for Meta's richer-card categorization: `music.song` for recordings, `music.album` for release-groups, `profile` for artists. Twitter inherits `summary_large_image` from the root but each page still sets `twitter.title` + `twitter.description` for distinct cache entries per URL.

**Link-preview crawler allowlist** is symbiotic across two files:
- `app/robots.ts` has an explicit `allow: /` rule listing every preview UA (facebookexternalhit, Facebot, Twitterbot, LinkedInBot, Slackbot, Discordbot, Bluesky Cardyb, Mastodon, WhatsApp, TelegramBot, Pinterest, redditbot). These overrides win over the wildcard `disallow: /recording/` etc. because robots.txt rule-matching is most-specific-UA-wins.
- `proxy.ts` mirrors the same set in an `ALLOWLIST_UA` regex that short-circuits at the top of the proxy, ahead of the scraper user-agent block and the rate limit, so a known preview crawler is never refused.

When adding a new entity route that should be shareable, check **both** files have the UA list intact and add the new `opengraph-image.tsx` + `generateMetadata` openGraph block alongside the page.

## Embed widgets

Iframe-friendly widgets at `/embed/track/<mbid>` (180px) and `/embed/album/<mbid>` (260px). Designed for third-party pages — no site nav, no auth, identical HTML for every visitor so the response is safe to edge-cache.

- **CSP exception** at `/embed/:path*` in `next.config.ts` swaps `frame-ancestors 'self'` for `frame-ancestors *`. Other security headers still apply.
- **Both widgets render on the server** with no client island: iframe context favors no-JS rendering.
- **Native `title=` tooltips** on favicons (not the popover `<IconTooltip>`) because popover tooltips clip at the iframe boundary. CSS-only label spans positioned `bottom-full` are the alternative pattern when we want richer copy (album embed uses this above the favicons; track embed uses native title).
- **Album embed has a `<details>` accordion** with the full tracklist. Pure HTML, no JS hydration cost.
- **Title / album links use `target="_top"`** so clicking from inside an iframe breaks out to `<SITE_URL>/<entity>/<mbid>` rather than navigating inside the iframe.

`<EmbedShareButton entity="track|album" mbid={...} />` is the in-app affordance that shows the copy-ready iframe snippet (see `components/achordion/embed-share-button.tsx`). Lives in the `afterTitle` row on entity pages alongside the streaming favicons.

## Share button and card embeds

`lib/share.ts` (pure, tested) owns every share id and URL: `SHARE_PAGES`, `SHARE_CARDS` (which cards exist and whether they take a period), `SHARE_PERIODS` (`30d`, `90d`, `1y` = current month + 11 before, `all`), embed themes (`light` / `dark` / `auto`) and sizes, and the builders `shareLink`, `embedSrc`, `ogImagePath`, `iframeCode`. Add a shareable card there first.

- `<PageShareButton>` sits at the end of the profile tabs, or beside the name below `md`; `<CardShareButton card name>` goes in an `<OverviewCard share>` slot. Both open one dialog (`components/achordion/share-button.tsx`; bottom sheet on mobile): copy link, native share, download image, and, for cards, the embed code with a live preview.
- `/embed/card/<card>?period=&theme=` is a server-rendered, no-JS widget built from the cached history only. Links use `target="_top"` and absolute `siteUrl()` URLs. It is `noindex`.
