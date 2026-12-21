"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/owner";
import { getLbTokenForRequest } from "@/lib/lb-token";
import {
  deleteListen,
  forgetListenBrainzUser,
  getListensPage,
  submitFeedback,
  submitImportListen,
} from "@/lib/clients/listenbrainz";
import { removeFromHistory, replaceInHistory, requestHistoryRefresh } from "@/lib/listen-history";
import { toStoredListen, type StoredListen } from "@/lib/listen-history-core";
import { foldField, parseListenEdit, sameAfterFolding } from "@/lib/listen-edit";
import { listenBrainzErrorKey, type ListenBrainzErrorKey } from "@/lib/upstream-error";
import { failureOf } from "@/lib/upstream-failure";

/** Error codes, not sentences: the client renders them through the
 *  `Actions.errors` messages so they follow the visitor's language. */
export type ActionErrorCode =
  | "signedOut"
  | "notOwner"
  | "noToken"
  | "failed"
  /** Edit: the corrected copy was sent but the old listen couldn't be deleted. */
  | "editPartial"
  /** Edit: ListenBrainz treats the correction as the same listen; nothing was deleted. */
  | "editNoEffect";
export type ActionResult =
  | { ok: true }
  | {
      ok: false;
      error: ActionErrorCode;
      /**
       * Why ListenBrainz didn't take the change, when that is what
       * failed: an id, shown through the `Upstream` messages. The
       * technical line stays on the server (the status dialog reads it).
       */
      upstream?: ListenBrainzErrorKey;
    };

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

/** Why a ListenBrainz call failed, for the result of an action. */
function upstreamOf(err: unknown): { upstream?: ListenBrainzErrorKey } {
  return failureOf(err) ? { upstream: listenBrainzErrorKey(err) } : {};
}

/** Forget what is cached about the owner and refresh every page or API route showing it. */
function revalidateOwner(owner: string) {
  forgetListenBrainzUser(owner);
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
    revalidateOwner(auth.owner);
    return { ok: true };
  } catch (e) {
    console.error("[feedbackTrackAction]", e instanceof Error ? e.message : e);
    return { ok: false, error: "failed", ...upstreamOf(e) };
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
    revalidateOwner(auth.owner);
    return { ok: true };
  } catch (e) {
    console.error("[deleteListenAction]", e instanceof Error ? e.message : e);
    return { ok: false, error: "failed", ...upstreamOf(e) };
  }
}

/**
 * Correct a listen's title, artist or album. ListenBrainz can't edit a
 * listen in place: the corrected copy is sent first, at the same time,
 * then the old one is deleted. If sending fails nothing is deleted; if
 * the delete fails the owner is told both copies exist ("editPartial").
 */
export async function editListenAction(input: {
  recordingMsid: string;
  listenedAt: number;
  track: string;
  artist: string;
  release: string | null;
  durationMs: number | null;
  /** The listen as it is now, to spot case-only corrections. */
  currentTrack: string;
  currentArtist: string;
  currentRelease: string | null;
}): Promise<ActionResult> {
  const auth = await ownerToken();
  if (!auth.ok) return auth;
  const edit = parseListenEdit(input);
  const now = Math.floor(Date.now() / 1000);
  if (
    !edit ||
    !MBID_RE.test(input.recordingMsid) ||
    !Number.isInteger(input.listenedAt) ||
    input.listenedAt <= 0 ||
    input.listenedAt > now
  ) {
    return { ok: false, error: "failed" };
  }
  const durationMs =
    typeof input.durationMs === "number" && Number.isFinite(input.durationMs) && input.durationMs > 0
      ? Math.round(input.durationMs)
      : null;
  try {
    await submitImportListen(auth.token, {
      listenedAt: input.listenedAt,
      track: edit.track,
      artist: edit.artist,
      release: edit.release,
      durationMs,
    });
  } catch (e) {
    console.error("[editListenAction] submit", e instanceof Error ? e.message : e);
    return { ok: false, error: "failed", ...upstreamOf(e) };
  }
  // Look for the corrected copy BEFORE deleting anything: when
  // ListenBrainz files it under the same MSID (a case-only fix can do
  // that), the "old" listen IS the new one and deleting it would lose it.
  const found = await findSubmitted(auth.owner, input.listenedAt, edit.track, edit.artist, input.recordingMsid).catch(
    () => null,
  );
  const original = parseListenEdit({
    track: input.currentTrack,
    artist: input.currentArtist,
    release: input.currentRelease,
  });
  if (found?.msid === input.recordingMsid || (!found && original && sameAfterFolding(edit, original))) {
    revalidateOwner(auth.owner);
    return { ok: false, error: "editNoEffect" };
  }
  try {
    await deleteListen(auth.token, input.recordingMsid, input.listenedAt);
  } catch (e) {
    console.error("[editListenAction] delete", e instanceof Error ? e.message : e);
    revalidateOwner(auth.owner);
    return { ok: false, error: "editPartial", ...upstreamOf(e) };
  }
  await replaceInHistory(
    { ts: input.listenedAt, msid: input.recordingMsid },
    found ?? {
      ts: input.listenedAt,
      // ListenBrainz assigns the MSID; until the next walk finds it,
      // this copy can't be deleted or edited again from Monochord.
      msid: null,
      track: edit.track,
      artist: edit.artist,
      release: edit.release,
      recordingMbid: null,
      releaseMbid: null,
      releaseGroupMbid: null,
      artistMbids: [],
      durationMs,
      caaReleaseMbid: null,
      caaId: null,
      client: "Monochord",
    },
  );
  revalidateOwner(auth.owner);
  return { ok: true };
}

/**
 * ListenBrainz stores submitted listens through a queue: look for the
 * corrected copy a few times so the cache gets its real MSID.
 */
async function findSubmitted(
  owner: string,
  ts: number,
  track: string,
  artist: string,
  oldMsid: string,
): Promise<StoredListen | null> {
  // Names are compared folded: ListenBrainz may normalise what it stores.
  const t = foldField(track);
  const a = foldField(artist);
  for (let attempt = 0; attempt < 3; attempt++) {
    await new Promise((r) => setTimeout(r, 1500));
    const page = await getListensPage(owner, { maxTs: ts + 1, count: 25 });
    const hits = page.filter(
      (l) =>
        l.listened_at === ts &&
        foldField(l.track_metadata.track_name) === t &&
        foldField(l.track_metadata.artist_name) === a,
    );
    // A copy with a new MSID is the corrected one. The old MSID alone
    // means ListenBrainz kept a single listen (after the last attempt).
    const fresh = hits.find((l) => l.recording_msid !== oldMsid);
    if (fresh) return toStoredListen(fresh);
    if (hits.length > 0 && attempt === 2) return toStoredListen(hits[0]);
  }
  return null;
}
