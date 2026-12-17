import { NextResponse } from "next/server";
import { getArtistGraph } from "@/lib/artist-graph";
import { listensSince } from "@/lib/artist-graph-core";
import { getListenHistory } from "@/lib/listen-history";
import { shortMemo } from "@/lib/short-memo";

/**
 * The Relations page's graph (`lib/artist-graph.ts`), plus each artist's
 * listens over the last 30 days and 12 months (node order), counted from
 * the history so the period pills resize the points. Memoized a minute in
 * memory: every visitor gets the same answer.
 */
const DAY_S = 86_400;

export async function GET() {
  try {
    const body = await shortMemo.get("relations-graph", 60_000, async () => {
      const { graph, status, progress } = await getArtistGraph();
      if (!graph) return { status, progress, graph: null, periods: null };
      const { listens } = await getListenHistory();
      const now = Math.floor(Date.now() / 1000);
      return {
        status,
        progress,
        graph,
        periods: {
          "30d": listensSince(graph, listens, now - 30 * DAY_S),
          "1y": listensSince(graph, listens, now - 365 * DAY_S),
        },
      };
    });
    return NextResponse.json(body, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (err) {
    console.warn("[relations] graph failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "unavailable" }, { status: 500 });
  }
}
