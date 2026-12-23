/**
 * Small helpers to address a ListenBrainz listen from a row (pure,
 * client-safe): its MSID, a stable key, and the fields the action
 * menus need.
 */
import type { Listen } from "./clients/listenbrainz";

/** `recording_msid` rides in `additional_info` (passthrough), untyped. */
export function listenMsid(listen: Listen): string | null {
  const info = listen.track_metadata.additional_info as Record<string, unknown> | undefined;
  const msid = info?.recording_msid ?? (listen as { recording_msid?: unknown }).recording_msid;
  return typeof msid === "string" ? msid : null;
}

/** Same second + same MSID = same listen. */
export function listenRowKey(listen: Listen): string {
  return `${listen.listened_at}|${listenMsid(listen) ?? listen.track_metadata.track_name}`;
}

export function listenTrackRef(listen: Listen, ownerUsername: string) {
  const meta = listen.track_metadata;
  return {
    recordingMbid: meta.mbid_mapping?.recording_mbid ?? meta.additional_info?.recording_mbid ?? null,
    recordingMsid: listenMsid(listen),
    trackName: meta.track_name,
    artistName: meta.artist_name,
    releaseMbid: meta.mbid_mapping?.release_mbid ?? meta.additional_info?.release_mbid ?? null,
    listenedAt: listen.listened_at,
    ownerUsername,
  };
}

/**
 * The listen as just corrected by the owner. The old MBID mapping and MSID
 * no longer apply: it can't be edited or deleted again until the page
 * reloads with the new listen's MSID.
 */
export function editedListen(
  listen: Listen,
  edit: { track: string; artist: string; release: string | null },
): Listen {
  return {
    ...listen,
    track_metadata: {
      ...listen.track_metadata,
      track_name: edit.track,
      artist_name: edit.artist,
      release_name: edit.release,
      mbid_mapping: undefined,
      additional_info: {
        ...listen.track_metadata.additional_info,
        recording_msid: undefined,
        recording_mbid: undefined,
      },
    },
  };
}
