---
paths:
  - "app/**/page.tsx"
  - "app/**/layout.tsx"
  - "app/**/loading.tsx"
  - "app/**/route.ts"
  - "app/**/actions.ts"
  - "components/**/*.tsx"
  - "lib/**/*.ts"
  - "proxy.ts"
---

# Rendering, data loading and the server / client boundary

## First paint

- **Every outbound request has a timeout.** Use `fetchWithTimeout` (`lib/fetch-timeout.ts`), `mbFetch` or the ListenBrainz client. A request that hangs never rejects, so `.catch()` doesn't help and the page stays on its skeleton. ESLint refuses a bare `fetch` in `lib/clients`.
- **What runs on every request fails open.** `checkRateLimit` (in `proxy.ts`) and the cache reads catch their errors and allow the request: a limiter or a cache that is down must not take the app down.
- **Await only what the header needs, stream the rest.** `app/(app)/release-group/[mbid]/page.tsx` is the reference: it awaits `getReleaseGroup`, then hands the other calls unawaited to children in `<Suspense>`. MusicBrainz answers one request a second, so each extra `await` before first paint costs about a second.
- Slow data that is the same for everyone (listener counts) lives in a client island reading an API route: `components/achordion/entity-listener-stats.tsx`.
- Pictures: paint the placeholder, then let `<CoverArt>` or `<LazyArtistAvatar>` swap the real one in.
- The MusicBrainz queue and the ListenBrainz gate are per process: Monochord runs as one instance.

`loading.tsx` covers navigation from another page; `<Suspense>` covers streaming inside a page. The generic `app/(app)/loading.tsx` is enough for most routes: add one only when its shape looks wrong next to the real layout.

## Server / client boundary

- A pure helper or constant used on both sides lives in `/lib`, outside any `"use client"` file. Next treats every export of a client file as client-only, even a string table.
- Being server-only spreads through imports. When a module holds a pure helper and something that reaches a `server-only` client, split it: `lib/x.ts` and `lib/x-server.ts` (see `lib/theme.ts` and `lib/theme-server.ts`).
- Props from a server component to a client one are plain data or rendered elements, not functions, classes or component references: pass `icon={<Search />}`, typed `ReactNode`, not `icon={Search}`.
- `route.ts` files only export handlers and route config. Put helpers in a module next to them.
