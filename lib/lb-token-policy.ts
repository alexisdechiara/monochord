import { isOwnerName } from "./owner-name.ts";

/**
 * Which ListenBrainz token a request may use. The server token
 * (`LISTENBRAINZ_TOKEN`) belongs to the owner: it is handed out only
 * when the signed-in user is the owner, and never to anyone else.
 * Pure so the rule can be unit-tested without a session.
 */
export function selectLbToken({
  viewerIsOwner,
  serverToken,
}: {
  viewerIsOwner: boolean;
  serverToken: string | null | undefined;
}): string | null {
  if (!viewerIsOwner) return null;
  const token = serverToken?.trim();
  return token ? token : null;
}

/**
 * The token for an action the owner made earlier, sent later without a
 * session (`lib/outbox.ts`). An action is only ever kept after
 * `requireOwner()`, under the owner's name: it is sent with the token
 * only while that name is still the instance's owner.
 */
export function selectKeptActionToken({
  keptFor,
  owner,
  serverToken,
}: {
  keptFor: string;
  owner: string;
  serverToken: string | null | undefined;
}): string | null {
  return selectLbToken({ viewerIsOwner: isOwnerName(keptFor, owner), serverToken });
}
