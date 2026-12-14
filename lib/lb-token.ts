import "server-only";
import { isOwner } from "@/lib/owner";
import { selectLbToken } from "@/lib/lb-token-policy";

/**
 * The owner's ListenBrainz token for this request, or null.
 *
 * Returns `LISTENBRAINZ_TOKEN` only when the signed-in user is the owner.
 * Server-only: the value is used for outbound ListenBrainz writes and is
 * never returned to the client, put in a cookie or logged.
 */
export async function getLbTokenForRequest(): Promise<string | null> {
  return selectLbToken({
    viewerIsOwner: await isOwner(),
    serverToken: process.env.LISTENBRAINZ_TOKEN,
  });
}
