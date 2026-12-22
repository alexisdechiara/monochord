# Monochord

A self-hosted, single-owner dashboard for your [ListenBrainz](https://listenbrainz.org) listening history.

One Monochord instance shows one person's listening: recent listens, stats, loved tracks, and read-only artist / album / track pages built from [MusicBrainz](https://musicbrainz.org) data. Visitors browse without an account. The owner signs in with MusicBrainz to love or unlove tracks and delete listens.

Monochord is a fork of [Achordion](https://github.com/jherskowitz/achordion) by Jason Herskowitz (MIT), trimmed down to a personal dashboard you can run on your own server.

## Features

- **Profile**: now playing (a record that spins while you listen), listening-since month, discovery of the month, recent listens, weekly top artists / albums / tracks, milestones.
- **Listens**: full history, live-updating.
- **Stats**: top artists, albums and tracks, listening activity and daily heatmap, for any range from this week to all time.
- **Loves**: the owner's loved tracks.
- **Catalog pages**: artist, album and track pages with covers, discography, tags and listener counts.
- **Embeds and share cards**: iframe widgets for tracks and albums, Open Graph images for every page.
- **Languages**: the interface follows the visitor's browser language (English and French today). See [Adding a language](#adding-a-language).
- **Light theme by default**, dark theme available.
- **No database server**: data comes from the ListenBrainz, MusicBrainz and Cover Art Archive APIs; the listening history and caches are kept in one SQLite file on the data volume, backed up daily.

## Run it locally

Requirements: Node.js 22 or later.

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev
```

Open http://localhost:3000.

### First visit: the setup wizard

A fresh instance needs no configuration at all. On the first visit, every page leads to a short setup wizard:

1. **Account**: prove which account is yours, by pasting your ListenBrainz user token (from https://listenbrainz.org/settings/; ListenBrainz says whose token it is) or, when this instance has a MetaBrainz app, by signing in with MetaBrainz. Nobody can claim someone else's name.
2. **Password**: the admin password you sign in with afterwards (at least 10 characters, stored as a scrypt hash). Skipped when `ADMIN_PASSWORD` is set.
3. **Token** (only after MetaBrainz): optional, it enables loves and deleting listens.
4. **Preferences**: time zone, default language, optional fanart.tv key.
5. **Done**: you're signed in, and the listening history starts downloading in the background. A one-time welcome screen then lets you pick a theme, a main colour, adaptive artist colours and the overview's layout (all editable later under **Customize**).

Everything is saved in `DATA_DIR/instance.json` (readable by the server only), together with a generated session secret. Afterwards, the owner signs in at `/login` with their name and password; the token and MetaBrainz stay available under "Other ways to sign in".

> **Who becomes the owner?** Like Ghost or Plausible, whoever finishes the wizard first. If your instance is reachable by others before you set it up, set `OWNER_USERNAME`: the wizard then only accepts that account.

**Configured by the environment only**: set `OWNER_USERNAME` (or `ADMIN_USERNAME`) and `ADMIN_PASSWORD`, and there is no wizard: the owner just signs in. Add `LISTENBRAINZ_TOKEN` for loves and deletions.

### Sign in with MetaBrainz (optional)

The MetaBrainz redirect needs a MusicBrainz OAuth application registered for your domain:

1. Sign in at https://musicbrainz.org and open **Account → Applications**.
2. Register a **web application**. Callback URL: `<your site URL>/api/auth/callback/musicbrainz` (for local development, `http://localhost:3000/api/auth/callback/musicbrainz`).
3. Put the client ID and secret in `AUTH_MUSICBRAINZ_ID` and `AUTH_MUSICBRAINZ_SECRET`.

The wizard then offers "Sign in with MetaBrainz" next to the token: on a fresh instance, the account MetaBrainz returns is the one that becomes the owner. MetaBrainz sign-in can't write to ListenBrainz, so the wizard asks for the token afterwards, as an optional step.

### Configuration

Environment variables are optional and always win over what the wizard saved; [`.env.example`](./.env.example) documents each one.

| Variable | Purpose |
| --- | --- |
| `OWNER_USERNAME` | ListenBrainz / MusicBrainz username shown by this instance. Set it to reserve the instance for that account (`ADMIN_USERNAME` works too) |
| `ADMIN_PASSWORD` | Owner's password (plain, or a `scrypt$…` hash). With `OWNER_USERNAME`, the wizard is skipped and the owner just signs in |
| `LISTENBRAINZ_TOKEN` | Owner's ListenBrainz token, for loves and deleting listens; only used server-side for the owner (a love or deletion made while ListenBrainz is down is kept and sent when it answers). With both this and `OWNER_USERNAME` set, the wizard is skipped |
| `SITE_URL` | Public URL, read at runtime; used for canonical links, sitemap, embeds and share cards (falls back to `AUTH_URL`) |
| `AUTH_SECRET` | Session secret; generated and stored in `DATA_DIR` when unset |
| `AUTH_MUSICBRAINZ_ID` / `AUTH_MUSICBRAINZ_SECRET` | MusicBrainz OAuth application, for the optional MetaBrainz sign-in |
| `DEFAULT_LOCALE` | Fallback interface language (`en` or `fr`) |
| `DISPLAY_TIMEZONE` | Time zone for dates and listening hours (default `Europe/Paris`) |
| `DATA_DIR` | Directory for the settings, the SQLite database (`monochord.db`) and its daily backups (mount a volume here) |
| `LISTENBRAINZ_API_URL` / `LISTENBRAINZ_LABS_API_URL` | Where the ListenBrainz API is called (default: the official servers). For tests against a local stand-in; links in the pages still go to listenbrainz.org |
| `HISTORY_SYNC_INTERVAL_MINUTES` | Minutes between background refreshes of the cached listening history (default 10, `0` disables the timer) |
| `IMAGE_CACHE_MB` | Disk budget for the AVIF / WebP copies of covers and artist photos in `DATA_DIR/images` (default 1000); least recently viewed go first |
| `FANART_API_KEY` | fanart.tv key, artist photo and album cover fallback (Wikidata, then fanart.tv, then Deezer for photos; Cover Art Archive, then fanart.tv, iTunes, Deezer for covers) |
| `THEAUDIODB_API_KEY` | TheAudioDB key (optional, the public test key is used otherwise): artist banner, logo, and the biography when Wikipedia has none |
| `TICKETMASTER_API_KEY` | Ticketmaster Discovery key (free): upcoming concerts of your artists near the approximate place set in Admin › Instance; without it only MusicBrainz events are used |
| `TRUST_PROXY_HEADER` | Header carrying the visitor's IP for rate limiting: `x-forwarded-for` (default), `x-real-ip` or `none` |

## Deploy

Monochord runs as a single Docker container behind a reverse proxy (Dokploy, Traefik, Caddy, nginx…), with a volume mounted at `DATA_DIR`. See [`docs/self-hosting.md`](./docs/self-hosting.md).

## Showcase site

The public page presenting the project lives in [`site/`](./site) (Next.js static export, English and French), with its own README.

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

The browser tests don't need ListenBrainz or MusicBrainz: `tests/stand-in/server.mjs` answers in their place with invented data. `E2E_LIVE=1 npm run e2e` runs them against the real services, `E2E_BASE_URL=https://… npm run e2e` against a running instance.

Conventions for contributors and coding agents are in [`AGENTS.md`](./AGENTS.md).

## Credits

- [Achordion](https://github.com/jherskowitz/achordion) by Jason Herskowitz, the project Monochord is forked from (MIT).
- Data from [ListenBrainz](https://listenbrainz.org), [MusicBrainz](https://musicbrainz.org) and the [Cover Art Archive](https://coverartarchive.org), all run by the [MetaBrainz Foundation](https://metabrainz.org).

## License

Monochord is free software, licensed under the **GNU Affero General Public License v3.0 or later** (AGPL-3.0-or-later). See [`LICENSE`](./LICENSE).

Copyright © 2026 Alexis De Chiara.

In plain words: you can use, run, modify and share Monochord, including commercially, but if you distribute a modified version **or run one as a service that other people use over a network**, you must publish your full source code under the same license. The footer's "Source code" link is how an instance offers its source to visitors: if you run a modified version, point it at your own repository.

The code inherited from [Achordion](https://github.com/jherskowitz/achordion) remains available under its original MIT license, Copyright © 2026 Jason Herskowitz. Its notice is kept in [`LICENSE-ACHORDION`](./LICENSE-ACHORDION), as the MIT license requires.
