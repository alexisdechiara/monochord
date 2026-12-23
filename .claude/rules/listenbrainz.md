---
paths:
  - "lib/clients/listenbrainz.ts"
  - "lib/upstream*"
  - "lib/outbox*"
  - "lib/db/outbox-store.ts"
  - "lib/lb-*"
  - "lib/swr-cache*"
  - "lib/last-good*"
  - "lib/keyed-lookup*"
  - "lib/loves.ts"
  - "lib/outbound-network.ts"
  - "app/**/track/actions.ts"
  - "app/api/user/**"
  - "app/api/upstream-status/**"
  - "components/achordion/upstream-*"
  - "components/achordion/stat-*"
  - "tests/stand-in/**"
---

# ListenBrainz: calls, failures, kept actions

## Calling ListenBrainz

- **Every call goes through `lib/clients/listenbrainz.ts`** (`lbFetch` for a read, one helper per write), which hands it to `upstreamCall()` (`lib/upstream-request.ts`) behind one gate per host (`lib/upstream-gate.ts`): four calls at a time, visitors before background work, ListenBrainz's rate-limit headers obeyed, and a pause after five failures in a row (15 s for a visitor's call, doubling up to 2 min for background work). All pure and unit-tested.
- Limits: 8 s for a call and 12 s in all for a page, 20 s and 30 s inside `inBackground()`. One more try at most: for a read after a network error, a 5xx or an unreadable answer; for a write only when the request provably never left. Never after a timeout.
- A body is read as text, then checked with the call's Zod schema: a web page sent with a 200 (seen for hours on 20/12) is a failure and is never cached.
- **Caching is in the client, not in Next's data cache**: in memory (`lib/swr-cache.ts`), fresh for the call's `revalidate`, then served at once while one refresh runs. The owner's data also has its last good answer in the `kv` store `lb-responses` (`lib/last-good.ts`, 30 days): shown when the call fails or takes more than `PATIENCE_MS`, and put back in memory after a restart. `stale: false` opts out (what must not be shown old, callers keeping their own copy); `CATALOG()` is for lookups about the catalog, memory only. Names and covers by recording MBID are kept one by one (`lib/keyed-lookup.ts`, store `lb-recordings`).
- After a write, `forgetListenBrainzUser(owner)` then `revalidatePath` (see `revalidateOwner()` in `app/(app)/track/actions.ts`).
- **No page waits for ListenBrainz before its first paint.** The owner's loves are a promise handed unawaited to `<LovedTracksProvider>`; the overview paints the last listen of the cached history, and the browser puts the playing track in the profile header. Don't put a cache around a result computed from ListenBrainz: it also remembers "nothing" after one failed call.
- Next bundles these modules several times, so their state (gates, cache, journal) lives on `globalThis` and **`instanceof` isn't reliable between copies**: use `failureOf()`, `refusalOf()`, or `ListenBrainzError`, which redefines it.
- `tuneOutboundConnections()` (`lib/outbound-network.ts`, first thing in `instrumentation.ts`) gives a connection attempt 4 s instead of Node's 250 ms and tries IPv4 first. The Alpine image always gets IPv6 addresses the container can't reach, and without this most calls failed with `fetch failed`. Keep it.
- `LISTENBRAINZ_API_URL` / `LISTENBRAINZ_LABS_API_URL` / `MUSICBRAINZ_API_URL` point the clients at another server. `node tests/stand-in/server.mjs` is one (port 4010): `/__mode?set=e500|e429|e401|html|slow|reset|ok[&only=<part of the path>]` makes it fail the way the real ones do, `/__log` lists what it received.

## When ListenBrainz fails

- A failure has one of six reasons (`ListenBrainzErrorKey`, `lib/upstream-error.ts`: `rateLimited`, `unavailable`, `unreachable`, `timeout`, `invalid`, `rejected`), worded in `Upstream.reasons.*`. API routes send it as `reason`, server actions as `upstream`, a render error as its digest (`LB_*`).
- **The technical message is for the signed-in owner only** (their choice). It stays in the log and in the journal (`lib/upstream-journal.ts`, in memory, the last hour is shown); `/api/upstream-status` gives everyone the state and the reasons, and adds endpoint, code and message when `isOwner()`. Don't send `failure.detail` to the client any other way.
- A card shows `<StatErrorNotice reason>`; inside `<StatErrorScope>` the page shows one banner instead, with the reason, "See more" and "Retry". While that banner is up the page refreshes itself after 30 s, 1 min and 2 min (visible tab only), then leaves it to "Retry". "See more" (`<UpstreamDetailsButton>`, `openUpstreamDetails()`) opens the one status dialog mounted in the app layout.
- Notifications (`useUpstreamToasts()`, rules in `lib/upstream-notice.ts`) are for the owner only, each with "See more": always for an action that didn't go through; once per 10 minutes for a poll or a background call that fails, never while the banner says it; once when ListenBrainz answers again.

## Kept actions

- A love, unlove or deletion that ListenBrainz can't take right now (any reason but `rejected`) is kept in the `pending_actions` table and sent by itself: `deliver()` in `lib/outbox.ts` (rules in `lib/outbox-core.ts`, storage in `lib/db/outbox-store.ts`, both tested). The action answers `{ ok: true, kept: reason }`. Without a database it fails as before.
- **Only keep what can be sent twice without harm**: after a timeout nobody knows if the first try went through. A correction (`editListenAction`) sends a new listen, so it is never kept.
- One row per track or listen (`outboxKey()`); a newer click replaces the row under a new id, and sends about the same key never overlap (`inTurn()`), so the last click wins. Rounds start from a timer (`startOutbox()`, `instrumentation.ts`), 1 to 5 minutes apart while they fail, stop at the first failure, and also run as soon as another change goes through.
- A love is keyed by its MBID, or by its MSID when ListenBrainz never linked the track (`byMsid`): both can be loved and unloved.
- What is waiting already shows: `withPendingLoves()` in the app layout, `withoutPendingUnloves()` in `lib/loves.ts`, and a deleted listen leaves the history at once. **Listens read straight from ListenBrainz go through `withoutDeletedListens()`** before they are shown.
- Only the owner sees the list (`pending` in `/api/upstream-status`, `<PendingActions>` in the status dialog: send now, cancel). A refused action stays there, isn't retried by itself, and a refused love no longer shows (a refused deletion stays hidden until its 48 h mark expires).

## After a mutation

Emptying the client's cache (`forgetListenBrainzUser`) is not enough when an action changes data shown by a page AND an API route. A route's HTTP **response** can also live in two places it doesn't reach:

1. **Any HTTP cache in front of the app** (a reverse proxy or browser honoring `Cache-Control: public, s-maxage=N`) can serve a stale copy of the same URL for up to `s-maxage` seconds after a mutation.
2. **The RSC payload cache** on the client — set per route segment when Next ships a server-rendered page. Without a path-level revalidation, navigating back to the page after a mutation serves a stale render.

Reference implementation: `revalidateOwner()` in `app/(app)/track/actions.ts`.

Rule of thumb: every URL that surfaces the mutated data should be in the `revalidatePath` list. Skipping the API-route paths is the easy miss — they don't show up in `git grep` for the page route.
