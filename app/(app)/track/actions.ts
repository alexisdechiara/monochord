"use server";

import { revalidateTag } from "next/cache";
import { auth } from "@/auth";
import { getLbTokenForRequest } from "@/lib/lb-token";
import { submitFeedback, deleteListen } from "@/lib/clients/listenbrainz";

/** Error codes, not sentences: the client renders them through the
 *  `Actions.errors` messages so they follow the visitor's language. */
export type ActionErrorCode = "signedOut" | "noToken" | "failed";
export type ActionResult = { ok: true } | { ok: false; error: ActionErrorCode };

async function requireUserToken(): Promise<
  | { ok: true; viewer: string; token: string }
  | { ok: false; error: ActionErrorCode }
> {
  const session = await auth();
  const viewer = session?.user?.mbUsername;
  if (!viewer) return { ok: false, error: "signedOut" };
  const token = await getLbTokenForRequest();
  if (!token) return { ok: false, error: "noToken" };
  return { ok: true, viewer, token };
}

export async function feedbackTrackAction(input: {
  recordingMbid: string;
  score: 0 | 1 | -1;
}): Promise<ActionResult> {
  const auth = await requireUserToken();
  if (!auth.ok) return auth;
  try {
    await submitFeedback(auth.token, input.recordingMbid, input.score);
    revalidateTag(`lb:user:${auth.viewer}:loved`, "max");
    return { ok: true };
  } catch (e) {
    console.error("[feedbackTrackAction]", e);
    return { ok: false, error: "failed" };
  }
}

export async function deleteListenAction(input: {
  recordingMsid: string;
  listenedAt: number;
}): Promise<ActionResult> {
  const auth = await requireUserToken();
  if (!auth.ok) return auth;
  try {
    await deleteListen(auth.token, input.recordingMsid, input.listenedAt);
    revalidateTag(`lb:user:${auth.viewer}:listens`, "max");
    return { ok: true };
  } catch (e) {
    console.error("[deleteListenAction]", e);
    return { ok: false, error: "failed" };
  }
}
