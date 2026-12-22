import "server-only";
import { isOwner } from "@/lib/owner";
import { ownerUsername } from "@/lib/owner-name";
import { selectKeptActionToken, selectLbToken } from "@/lib/lb-token-policy";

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

/**
 * The token for actions kept for `keptFor` while ListenBrainz wasn't
 * answering, or null. The only use of the token without a session:
 * `lib/outbox.ts` and nothing else.
 */
export function getLbTokenForKeptActions(keptFor: string): string | null {
  return selectKeptActionToken({
    keptFor,
    owner: ownerUsername(),
    serverToken: process.env.LISTENBRAINZ_TOKEN,
  });
}
