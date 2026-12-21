import { NextResponse } from "next/server";
import { getArtistGraph } from "@/lib/artist-graph";
import { listensSince } from "@/lib/artist-graph-core";
import { getListenHistory } from "@/lib/listen-history";
import { shortMemo } from "@/lib/short-memo";

/**
 * The Relations page's graph (`lib/artist-graph.ts`), plus each artist's
 * listens over the last 30 days and 12 months (node order), counted from
 * the history so the period pills resize the points. Those counts are
 * memoized a minute: every visitor gets the same
 * answer. "No map yet" is never cached, so the map shows as soon as it's drawn.
 */
const DAY_S = 86_400;

export async function GET() {
  try {
    const { graph, status, progress } = await getArtistGraph();
    if (!graph) {
      return NextResponse.json(
        { status, progress, graph: null, periods: null },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const count = async () => {
      const { listens } = await getListenHistory();
      const now = Math.floor(Date.now() / 1000);
      return {
        builtAt: graph.builtAt,
        periods: {
          "30d": listensSince(graph, listens, now - 30 * DAY_S),
          "1y": listensSince(graph, listens, now - 365 * DAY_S),
        },
      };
    };
    const memo = await shortMemo.get("relations-periods", 60_000, count);
    // Counts follow the node order of one build: a newer graph needs its own.
    const { periods } = memo.builtAt === graph.builtAt ? memo : await count();
    return NextResponse.json(
      { status, progress, graph, periods },
      { headers: { "Cache-Control": "private, max-age=60" } },
    );
  } catch (err) {
    console.warn("[relations] graph failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "unavailable" }, { status: 500 });
  }
}
