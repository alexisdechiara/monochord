import { NextRequest, NextResponse } from "next/server";
import { isOwnerName } from "@/lib/owner-name";
import { getRecentListens } from "@/lib/clients/listenbrainz";
import { withoutDeletedListens } from "@/lib/listen-history";
import { shortMemo } from "@/lib/short-memo";
import { listenBrainzErrorKey } from "@/lib/upstream-error";
import { failureOf } from "@/lib/upstream-failure";

interface RouteContext {
  params: Promise<{ name: string }>;
}

/**
 * The owner's most recent listens, for the live list on the profile
 * page (polled every 15 s). Read live from ListenBrainz, memoized for
 * 10 s in memory so polling visitors share one call.
 *
 * Response: `listens` (same shape as the server-rendered list) and
 * `latestTs` (lets the client tell quickly whether anything changed).
 * When ListenBrainz fails: 502 with the `reason` (an id, see
 * `lib/upstream-error.ts`); the technical message stays on the server.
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
    const latest = await shortMemo.get(`recent-listens:${name.toLowerCase()}`, 10_000, () =>
      getRecentListens(name, { count: 25, live: true }),
    );
    const listens = await withoutDeletedListens(latest);
    const latestTs = listens[0]?.listened_at ?? null;
    return NextResponse.json(
      { listens, latestTs },
      // Tell browsers + intermediate caches to never store this — the
      // whole point of the route is real-time-ish updates.
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    // The upstream message (status, path, body excerpt) stays in the
    // log, where the ListenBrainz client has already written it.
    if (!failureOf(err)) {
      console.warn("[recent-listens] failed:", err instanceof Error ? err.message : err);
    }
    return NextResponse.json(
      { error: "upstream", reason: listenBrainzErrorKey(err) },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
