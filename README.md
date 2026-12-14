# Monochord

A self-hosted, single-owner dashboard for your [ListenBrainz](https://listenbrainz.org) listening history.

One Monochord instance shows one person's listening: recent listens, stats, loved tracks, and read-only artist / album / track pages built from [MusicBrainz](https://musicbrainz.org) data. Visitors browse without an account. The owner signs in with MusicBrainz to love or unlove tracks and delete listens.

Monochord is a fork of [Achordion](https://github.com/jherskowitz/achordion) by Jason Herskowitz (MIT), trimmed down to a personal dashboard you can run on your own server.

## Features

- **Profile**: now playing, recent listens, weekly top artists / albums / tracks, listener fingerprint, milestones.
- **Listens**: full history, live-updating.
- **Stats**: top artists, albums and tracks, listening activity and daily heatmap, for any range from this week to all time.
- **Loves**: the owner's loved tracks.
- **Catalog pages**: artist, album and track pages with covers, discography, tags and listener counts.
- **Embeds and share cards**: iframe widgets for tracks and albums, Open Graph images for every page.
- **Languages**: the interface follows the visitor's browser language (English and French today). See [Adding a language](#adding-a-language).
- **Light theme by default**, dark theme available.
- **No database**: data comes from the ListenBrainz, MusicBrainz and Cover Art Archive APIs; a few caches are kept as JSON files.

## Run it locally

Requirements: Node.js 22 or later.

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev
```

Open http://localhost:3000.

### Configuration

All settings are environment variables; [`.env.example`](./.env.example) documents each one.

| Variable | Required | Purpose |
| --- | --- | --- |
| `OWNER_USERNAME` | yes | ListenBrainz / MusicBrainz username shown by this instance |
| `SITE_URL` | yes | Public URL, read at runtime; used for canonical links, sitemap, embeds and share cards (falls back to `AUTH_URL`) |
| `AUTH_SECRET` | yes | Session secret (`npx auth secret`) |
| `AUTH_MUSICBRAINZ_ID` / `AUTH_MUSICBRAINZ_SECRET` | yes | MusicBrainz OAuth application for the owner's sign-in |
| `AUTH_TRUST_HOST` | behind a proxy | Set to `true` when running behind a reverse proxy |
| `LISTENBRAINZ_TOKEN` | for writes | Owner's ListenBrainz token; only used server-side for the owner |
| `DEFAULT_LOCALE` | no | Fallback interface language (`en` or `fr`) |
| `DISPLAY_TIMEZONE` | no | Time zone for dates and listening hours (default `Europe/Paris`) |
| `DATA_DIR` | no | Directory for JSON caches and the listening-history file (mount a volume here) |
| `HISTORY_SYNC_INTERVAL_MINUTES` | no | Minutes between background refreshes of the cached listening history (default 10, `0` disables the timer) |
| `FANART_API_KEY` | no | fanart.tv key, artist photo fallback |

### MusicBrainz OAuth application

1. Sign in at https://musicbrainz.org and open **Account → Applications**.
2. Register a **web application**. Callback URL: `<your site URL>/api/auth/callback/musicbrainz` (for local development, `http://localhost:3000/api/auth/callback/musicbrainz`).
3. Copy the client ID and secret into `AUTH_MUSICBRAINZ_ID` and `AUTH_MUSICBRAINZ_SECRET`.

## Deploy

Monochord is meant to run as a single Docker container behind a reverse proxy (Dokploy, Traefik, Nginx…), with a volume mounted at `DATA_DIR`. Docker instructions will be added with the deployment setup.

## Adding a language

1. Add the language code to `LOCALES` in `lib/i18n/config.ts`.
2. Copy `messages/en.json` to `messages/<code>.json` and translate the values.
3. Run `npm run test:unit`: it checks that every language defines the same keys.

## Development

```bash
npm run lint        # ESLint
npx tsc --noEmit    # type check
npm run test:unit   # unit tests (node --test)
npm run e2e         # Playwright smoke tests against a production build
```

Conventions for contributors and coding agents are in [`AGENTS.md`](./AGENTS.md).

## Credits

- [Achordion](https://github.com/jherskowitz/achordion) by Jason Herskowitz, the project Monochord is forked from (MIT).
- Data from [ListenBrainz](https://listenbrainz.org), [MusicBrainz](https://musicbrainz.org) and the [Cover Art Archive](https://coverartarchive.org), all run by the [MetaBrainz Foundation](https://metabrainz.org).

## License

MIT. See [`LICENSE`](./LICENSE).
