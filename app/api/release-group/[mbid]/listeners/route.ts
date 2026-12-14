import { NextResponse, type NextRequest } from "next/server";
import { getReleaseGroupListeners } from "@/lib/clients/listenbrainz";

/**
 * Listener counts for an album page header. Fetched post-hydration by
 * `<EntityHeaderListenerStats>` so the slow / hang-prone ListenBrainz
 * stats call never sits in the page's server render. Viewer-agnostic,
 * so cacheable.
 */

interface ListenersPayload {
  totalListens: number | null;
  totalListeners: number | null;
}

const CACHE: Record<string, string> = {
  "CDN-Cache-Control": "public, s-maxage=21600, stale-while-revalidate=86400",
  "Cache-Control": "public, max-age=0, must-revalidate",
};

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ mbid: string }> },
): Promise<NextResponse> {
  const { mbid } = await params;
  const stats = await getReleaseGroupListeners(mbid).catch(() => null);
  const payload: ListenersPayload = {
    totalListens: stats?.total_listen_count ?? null,
    totalListeners: stats?.total_user_count ?? null,
  };
  return NextResponse.json(payload, { headers: CACHE });
}
