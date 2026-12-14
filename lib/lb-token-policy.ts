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
