import "server-only";
import {
  getRecordingMetadata,
  getUserFeedbackPage,
  type FeedbackItem,
} from "@/lib/clients/listenbrainz";
import { caaReleaseUrl } from "@/lib/clients/coverart";
import { getListenHistory } from "@/lib/listen-history";
import { listensOfLoves, withKnownArtists } from "@/lib/loves-stats";
import { pendingActions } from "@/lib/outbox";

export interface LovedTrack {
  trackName: string;
  artistName: string;
  recordingMbid: string | null;
  /** What ListenBrainz knows the love by when there is no MBID. */
  recordingMsid: string | null;
  artistMbid: string | null;
  releaseName: string | null;
  releaseMbid: string | null;
  /**
   * Release-group MBID — used by the album link so it lands on the
   * canonical "this is the album" entity rather than a specific
   * edition. null when LB didn't ship one in either the metadata
   * lookup or the listen's track_metadata.
   */
  releaseGroupMbid: string | null;
  /**
   * Cover URL — preferred archive.org direct URL when LB gave us
   * caa_id+caa_release_mbid, otherwise fall back to caaReleaseUrl
   * which 302s to the right size.
   */
  cover: string | null;
  lovedAt: number;
}

function pickCoverUrl(
  caaReleaseMbid: string | undefined,
  caaId: number | string | undefined,
  releaseMbid: string | undefined,
): string | null {
  if (caaReleaseMbid && caaId) {
    return `https://archive.org/download/mbid-${caaReleaseMbid}/mbid-${caaReleaseMbid}-${caaId}_thumb250.jpg`;
  }
  if (releaseMbid) return caaReleaseUrl(releaseMbid, 250);
  return null;
}

/**
 * Fetch + enrich a user's loves into the row shape used by the list.
 */
export async function loadLoves(
  name: string,
  count = 50,
): Promise<{ feedback: FeedbackItem[]; tracks: LovedTrack[]; total: number }> {
  const page = await getUserFeedbackPage(name, { score: 1, count });
  const feedback = withoutPendingUnloves(name, page.feedback);
  const total = page.total - (page.feedback.length - feedback.length);
  return { feedback, tracks: await enrichLoves(feedback), total };
}

/** ListenBrainz serves loves 100 at a time: walk the pages up to `max`. */
export async function loadAllLoves(
  name: string,
  max = 500,
): Promise<{ tracks: LovedTrack[]; total: number }> {
  const PAGE = 100;
  const first = await getUserFeedbackPage(name, { score: 1, count: PAGE });
  const feedback = [...first.feedback];
  const want = Math.min(first.total, max);
  const offsets: number[] = [];
  for (let o = PAGE; o < want; o += PAGE) offsets.push(o);
  const pages = await Promise.all(
    offsets.map((offset) => getUserFeedbackPage(name, { score: 1, count: PAGE, offset })),
  );
  for (const p of pages) feedback.push(...p.feedback);
  const shown = feedback.slice(0, want);
  const left = withoutPendingUnloves(name, shown);
  return { tracks: await enrichLoves(left), total: first.total - (shown.length - left.length) };
}

/** Minus what the owner unloved while ListenBrainz wasn't answering. */
function withoutPendingUnloves(name: string, feedback: FeedbackItem[]): FeedbackItem[] {
  const unloved = new Set(
    pendingActions(name).flatMap(({ action, refused }) =>
      action.kind === "feedback" && action.score !== 1 && !refused ? [action.mbid] : [],
    ),
  );
  return unloved.size === 0 ? feedback : feedback.filter((f) => !unloved.has(f.recording_mbid || f.recording_msid || ""));
}

async function enrichLoves(feedback: FeedbackItem[]): Promise<LovedTrack[]> {
  if (feedback.length === 0) return [];

  // Loves before LB's MB-mapping work only carry recording_msid (no
  // mbid) — those won't enrich. Filter to MBID-bearing entries before
  // hitting the metadata endpoint, then merge any text-only rows back
  // in afterwards so the user still sees them in date order.
  const mbidLoves = feedback.filter(
    (f): f is FeedbackItem & { recording_mbid: string } =>
      typeof f.recording_mbid === "string" && f.recording_mbid.length > 0,
  );
  const enriched = await getRecordingMetadata(
    mbidLoves.map((f) => f.recording_mbid),
  );

  // Loves MusicBrainz doesn't know may come without a name, artist or
  // cover: the owner listened to those tracks, so the history has them.
  const unknown = feedback.filter((f) => !enriched.get(f.recording_mbid ?? "")?.recording?.name);
  const listens = unknown.length > 0 ? listensOfLoves(unknown, (await getListenHistory()).listens) : [];
  const heard = new Map(unknown.map((f, i) => [f, listens[i]]));

  const tracks: LovedTrack[] = feedback.flatMap((f) => {
    const listen = heard.get(f);
    const meta = f.recording_mbid
      ? enriched.get(f.recording_mbid)
      : undefined;
    const trackName =
      meta?.recording?.name ?? f.track_metadata?.track_name ?? listen?.track ?? null;
    const artistName =
      meta?.artist?.name ??
      meta?.artist?.artists?.[0]?.name ??
      f.track_metadata?.artist_name ??
      listen?.artist ??
      null;
    if (!trackName || !artistName) return [];
    const cover = pickCoverUrl(
      meta?.release?.caa_release_mbid ??
        f.track_metadata?.mbid_mapping?.caa_release_mbid ??
        listen?.caaReleaseMbid ??
        undefined,
      meta?.release?.caa_id ??
        f.track_metadata?.mbid_mapping?.caa_id ??
        listen?.caaId ??
        undefined,
      meta?.release?.mbid ??
        f.track_metadata?.mbid_mapping?.release_mbid ??
        f.track_metadata?.additional_info?.release_mbid ??
        listen?.releaseMbid ??
        undefined,
    );
    return [
      {
        trackName,
        artistName,
        recordingMbid: f.recording_mbid ?? null,
        recordingMsid: f.recording_msid ?? null,
        artistMbid:
          meta?.artist?.artists?.[0]?.artist_mbid ??
          f.track_metadata?.mbid_mapping?.artist_mbids?.[0] ??
          listen?.artistMbids[0] ??
          null,
        releaseName:
          meta?.release?.name ?? f.track_metadata?.release_name ?? listen?.release ?? null,
        releaseMbid: meta?.release?.mbid ?? null,
        releaseGroupMbid:
          meta?.release?.release_group_mbid ??
          f.track_metadata?.additional_info?.release_group_mbid ??
          listen?.releaseGroupMbid ??
          null,
        cover,
        lovedAt: f.created,
      },
    ];
  });
  return withKnownArtists(tracks);
}

