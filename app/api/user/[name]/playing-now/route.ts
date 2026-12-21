import { NextRequest, NextResponse } from "next/server";
import { isOwnerName } from "@/lib/owner-name";
import { getPlayingNow } from "@/lib/clients/listenbrainz";
import { shortMemo } from "@/lib/short-memo";
import { listenBrainzErrorKey } from "@/lib/upstream-error";
import { failureOf } from "@/lib/upstream-failure";

interface RouteContext {
  params: Promise<{ name: string }>;
}

/**
 * The owner's currently-playing track, for the live on-air indicator.
 * Read live from ListenBrainz (`live: true`: never a cached answer),
 * memoized for 5 s in memory so any number of visitors polling every
 * 10–20 s cost at most one ListenBrainz call per 5 s.
 *
 * When ListenBrainz fails: `unavailable` with the `reason` (an id, see
 * `lib/upstream-error.ts`). The technical message stays on the server.
 */
export async function GET(_req: NextRequest, ctx: RouteContext) {
  const { name } = await ctx.params;
  // Single-owner instance: only proxy the owner's data, so the route
  // can't be used as an open ListenBrainz relay for any account.
  if (!isOwnerName(name)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (!name) {
    return NextResponse.json({ error: "missing username" }, { status: 400 });
  }
  try {
    const listen = await shortMemo.get(`playing-now:${name.toLowerCase()}`, 5_000, () =>
      getPlayingNow(name, { live: true }),
    );
    return NextResponse.json({ listen }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    // ListenBrainz down or returning HTML: the on-air indicator is
    // decorative, so degrade to "nothing playing" instead of a 5xx the
    // poller would log as an error on every page. The ListenBrainz
    // client has already logged its own failures.
    if (!failureOf(err)) {
      console.warn("[playing-now] failed:", err instanceof Error ? err.message : err);
    }
    return NextResponse.json(
      { listen: null, unavailable: true, reason: listenBrainzErrorKey(err) },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
}
