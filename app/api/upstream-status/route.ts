import { isOwner } from "@/lib/owner";
import { statusView, upstreamJournal } from "@/lib/upstream-journal";
import type { UpstreamStatusPayload } from "@/lib/upstream-status-payload";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * What the calls to ListenBrainz ran into lately, for the "See more"
 * dialog. Read from the journal in memory: no call is made upstream.
 *
 * Everyone gets the state and the reason of each recent failure
 * (connection, timeout, HTTP status). The technical line (endpoint,
 * error code, message) is only added for the signed-in owner: it names
 * the owner's account and the addresses the server tried.
 */
export async function GET() {
  const now = Date.now();
  // A failed session lookup must not turn a visitor into the owner.
  const detailed = await isOwner().catch(() => false);
  const payload: UpstreamStatusPayload = {
    now,
    listenbrainz: statusView(upstreamJournal.snapshot("listenbrainz", now), now, { detailed }),
  };
  return Response.json(payload, { headers: NO_STORE });
}
