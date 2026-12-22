<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Monochord — agent guide

Companion to [`README.md`](./README.md). Monochord is a **single-owner ListenBrainz dashboard**, forked from [Achordion](https://github.com/jherskowitz/achordion) (MIT). One instance shows one person's listening (`OWNER_USERNAME`); visitors browse read-only, and only the owner can change anything (love / unlove, delete a listen). Anyone can run their own instance for their own account: nothing may be hard-coded to a specific user.

What was removed from Achordion and must not come back without the owner asking: multi-user surfaces (feed, follows, user search, community, similar users), playlists and radio, Parachord deep links, Bluesky, CritiqueBrainz, Odesli / track-links cache, external charts, feature flags, announcements, Upstash, Vercel Analytics. `/user/*` redirects to `/`. Lyrics (LRCLIB) were turned down too.

Application components are in `components/achordion/`: the folder name is kept from the fork.

## Working together

- Ask your questions together before you start, then carry on to the end. List the assumptions you made in your last message. Something irreversible that I didn't ask for is still a question.
- Do what was asked. Note other improvements at the end, without making them.
- Run the tests for what you changed, then the full suite once at the end. Check as much as needed for sign-in, owner-only access, tokens and database migrations.
- When another agent objects, check whether the objection holds before you stop.

## Rules by area

These files hold the detail. Claude Code loads each one when it opens a matching file; other agents should read the ones for the area they touch.

| Working on | Read |
| --- | --- |
| Pages and components | `.claude/rules/ui.md`, `.claude/rules/i18n.md`, `.claude/rules/rendering.md` |
| Overview blocks, statistics, page layout | `.claude/rules/overview.md` |
| Artist, album and track data | `.claude/rules/artist-data.md` |
| Relations map | `.claude/rules/relations-map.md` |
| Covers and photos | `.claude/rules/pictures.md` |
| ListenBrainz calls, failures, owner actions | `.claude/rules/listenbrainz.md` |
| MusicBrainz client | `.claude/rules/musicbrainz.md` |
| Database, caches, history | `.claude/rules/storage.md` |
| Admin, sign-in, themes, installed app | `.claude/rules/admin-and-themes.md` |
| Preview cards, embeds, sharing | `.claude/rules/sharing.md` |

## Owner vs visitor

- `lib/owner-name.ts` (`ownerUsername()`) reads `OWNER_USERNAME`. Profile routes live in `app/(app)/(profil)/` at `/`, `/listens`, `/stats`, `/loves`.
- `lib/owner-name.ts` also holds the pure checks (`isOwnerName`, `checkOwner`); `lib/owner.ts` (server-only) wraps them with the session: `currentViewer()`, `isOwner()`, `requireOwner()`.
- **Every write server action calls `requireOwner()` first**, before reading the token or the input, and returns its error code on failure. See `app/(app)/track/actions.ts`.
- The server-side ListenBrainz token (`LISTENBRAINZ_TOKEN`) is read only through `getLbTokenForRequest()` (`lib/lb-token.ts`), which returns it only when `isOwner()` (rule in `lib/lb-token-policy.ts`, unit-tested). One exception: `getLbTokenForKeptActions()`, for `lib/outbox.ts` only, sends without a session what the owner did while ListenBrainz was down (see "Kept actions"). It is never sent to the client, put in a cookie or logged. ListenBrainz reads are always anonymous.
- Only the owner can sign in: the Auth.js `signIn` callback sends any other MusicBrainz account to `/login?error=NotOwner`. The session exposes `user.isOwner` for client islands.
- Visitors get no write buttons: owner controls are client islands gated on `session.user.isOwner`, and the server render has no session, so the HTML never contains them.
- `/api/user/[name]/*` only serve `OWNER_USERNAME` (404 for anyone else). Their ListenBrainz reads are memoized a few seconds in memory (`lib/short-memo.ts`): every visitor polls the same data. When ListenBrainz fails they answer with the reason (an id), never the technical message: see "When ListenBrainz fails".
- A static unit test (`lib/server-actions.test.ts`) fails when an exported server action under `app/(app)` doesn't start with `requireOwner()` / `ownerToken()`.

## The server

- Entity URLs whose id isn't an MBID (`/artist/foo`) get a 404 from `proxy.ts` (`isMalformedEntityPath`) before any MusicBrainz call.
- Monochord runs as a single Docker container behind a reverse proxy. There is no edge cache or firewall in front of it; `proxy.ts` blocks scraper user agents and rate-limits page renders.

## Public URL

- Anything that needs an absolute URL (canonical links, sitemap, robots, embeds, share cards) uses `siteUrl()` from `lib/site-url.ts`, which reads `SITE_URL` (then `AUTH_URL`, then localhost) at runtime so one Docker image serves any domain. Routes using it must render dynamically. Client code uses `window.location.origin`. No `NEXT_PUBLIC_*` variable is needed, and none should be added: it would be frozen into the image at build time. Never hard-code a domain.

## Content-Security-Policy

`next.config.ts` ships an **enforcing** Content-Security-Policy via the `CSP` constant — full directive set (default-src / script-src / style-src / connect-src / img-src / font-src / frame-src / frame-ancestors / object-src / base-uri / form-action / upgrade-insecure-requests). The allowlist is inventoried from the codebase: every external host the app intentionally talks to (ListenBrainz, MusicBrainz, Wikidata, Wikipedia, Cover Art Archive, archive.org, DiceBear, iTunes / Deezer covers, Google s2 favicons) is named.

**When adding a new external API / image source / favicon CDN, extend the right CSP directive in `next.config.ts`** — otherwise the request gets blocked outright (no more report-only safety net) and the page silently misses content / functionality.

The smoke suite at `tests/e2e/` catches the gross-regression case (own-origin failures + console errors), so a missed allowlist that breaks rendering surfaces as a red CI run on the PR that introduced it. For a soft rollout when adding a particularly risky new directive, swap `key: "Content-Security-Policy"` to `key: "Content-Security-Policy-Report-Only"` for one deploy, walk the routes again, then re-flip.

## Commands

- `npm run dev`, `npm run build`. **Both use webpack, not Turbopack**: on Next 16, Turbopack dropped fresh Tailwind classes in dev, and its production build pointed at chunks it never wrote, which stalled hydration for about 7 seconds. `dev:turbo` and `build:turbo` are there to test whether a later release fixes both. `globals.css` pins its `@source` folders for the same reason. If a class is missing in dev: stop the server, delete `.next`, restart, hard-reload.
- Before committing: `npx --no-install tsc --noEmit`, `npx --no-install eslint app components lib`, `npm run test:unit` (`node --test`, files named `lib/**/*.test.ts`).
- **Smoke tests:** `npm run e2e` runs the Playwright suite under `tests/e2e/` against a fresh `next build && next start` boot. The same suite runs against an arbitrary deployment via `E2E_BASE_URL=https://… npm run e2e` (skips the local web server). **The suite never calls ListenBrainz or MusicBrainz**: `playwright.config.ts` starts `tests/stand-in/server.mjs`, which answers with invented listens and the `STABLE_MBIDS`; a new page or call needs its answer added there. `E2E_LIVE=1` uses the real services. CI runs it on every PR + push to main via `.github/workflows/e2e.yml`. Coverage is intentionally a small surface area: the profile pages, one canonical artist/release-group/recording, the French interface, and the utility routes (robots, sitemap, OG image, auth providers). Add to it when you find a regression class the existing specs would have caught.
- Commit subjects say what changes for the user, not how. Don't amend commits unless asked.
- Production is a Docker standalone build (`Dockerfile`, README). A push to `main` builds and may deploy: nothing goes there without the owner's explicit go-ahead.
