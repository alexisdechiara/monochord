import { NextResponse } from "next/server";
import { getArtistGraph } from "@/lib/artist-graph";
import { displayTimeZone } from "@/lib/display-timezone";
import { getListenHistory } from "@/lib/listen-history";
import { makeLocalizer } from "@/lib/overview-stats";
import { relationsTimeline } from "@/lib/relations-replay";
import { shortMemo } from "@/lib/short-memo";

/**
 * Listens per artist of the map and month, for the Relations page's replay
 * (`lib/relations-replay.ts`), counted from the history. Asked for only when
 * a visitor starts the replay; every visitor gets the same answer, so it is
 * memoized a minute. 404 while there is no map.
 */
export async function GET() {
  try {
    const { graph } = await getArtistGraph();
    if (!graph) return NextResponse.json({ error: "empty" }, { status: 404, headers: { "Cache-Control": "no-store" } });
    const count = async () => {
      const { listens } = await getListenHistory();
      return { builtAt: graph.builtAt, timeline: relationsTimeline(graph, listens, makeLocalizer(displayTimeZone())) };
    };
    const memo = await shortMemo.get("relations-timeline", 60_000, count);
    // Counts follow the node order of one build: a newer graph needs its own.
    const { timeline } = memo.builtAt === graph.builtAt ? memo : await count();
    if (!timeline) return NextResponse.json({ error: "empty" }, { status: 404, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json(timeline, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (err) {
    console.warn("[relations] timeline failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "unavailable" }, { status: 500 });
  }
}
