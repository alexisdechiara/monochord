"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { requireOwner } from "@/lib/owner";
import { getLbTokenForRequest } from "@/lib/lb-token";
import { cacheTagsLB, submitFeedback, deleteListen } from "@/lib/clients/listenbrainz";
import { removeFromHistory, requestHistoryRefresh } from "@/lib/listen-history";

/** Error codes, not sentences: the client renders them through the
 *  `Actions.errors` messages so they follow the visitor's language. */
export type ActionErrorCode = "signedOut" | "notOwner" | "noToken" | "failed";
export type ActionResult = { ok: true } | { ok: false; error: ActionErrorCode };

const MBID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Every write goes through here first: the caller must be the owner,
 * and only then is the server-side ListenBrainz token read.
 */
async function ownerToken(): Promise<
  { ok: true; owner: string; token: string } | { ok: false; error: ActionErrorCode }
> {
  const owner = await requireOwner();
  if (!owner.ok) return owner;
  const token = await getLbTokenForRequest();
  if (!token) return { ok: false, error: "noToken" };
  return { ok: true, owner: owner.owner, token };
}

/** Bust the data cache and every page or API route showing the owner's data. */
function revalidateOwner(owner: string, tag: string) {
  revalidateTag(tag, "max");
  for (const path of ["/", "/listens", "/stats", "/loves"]) revalidatePath(path);
  revalidatePath(`/api/user/${owner}/recent-listens`);
  requestHistoryRefresh();
}

export async function feedbackTrackAction(input: {
  recordingMbid: string;
  score: 0 | 1 | -1;
}): Promise<ActionResult> {
  const auth = await ownerToken();
  if (!auth.ok) return auth;
  if (!MBID_RE.test(input.recordingMbid) || ![0, 1, -1].includes(input.score)) {
    return { ok: false, error: "failed" };
  }
  try {
    await submitFeedback(auth.token, input.recordingMbid, input.score);
    revalidateOwner(auth.owner, `lb:user:${auth.owner}:loved`);
    return { ok: true };
  } catch (e) {
    console.error("[feedbackTrackAction]", e instanceof Error ? e.message : e);
    return { ok: false, error: "failed" };
  }
}

export async function deleteListenAction(input: {
  recordingMsid: string;
  listenedAt: number;
}): Promise<ActionResult> {
  const auth = await ownerToken();
  if (!auth.ok) return auth;
  if (!MBID_RE.test(input.recordingMsid) || !Number.isInteger(input.listenedAt)) {
    return { ok: false, error: "failed" };
  }
  try {
    await deleteListen(auth.token, input.recordingMsid, input.listenedAt);
    await removeFromHistory({ ts: input.listenedAt, msid: input.recordingMsid });
    revalidateOwner(auth.owner, cacheTagsLB.userListens(auth.owner));
    return { ok: true };
  } catch (e) {
    console.error("[deleteListenAction]", e instanceof Error ? e.message : e);
    return { ok: false, error: "failed" };
  }
}
