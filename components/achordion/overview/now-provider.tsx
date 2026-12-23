"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Listen, PlayingNowListen } from "@/lib/clients/listenbrainz";
import { editedListen, listenRowKey } from "@/lib/listen-ref";
import { sameTrack, type PlayFact, type ShownTrack } from "@/lib/now-hero";
import { usePlayingNow } from "../use-playing-now";
import { useRecentListens } from "../use-recent-listens";

type Metadata = Listen["track_metadata"] | PlayingNowListen["track_metadata"];

export const trackOf = (m: Metadata): ShownTrack => ({
  mbid: m.mbid_mapping?.recording_mbid ?? m.additional_info?.recording_mbid ?? null,
  artist: m.artist_name,
  track: m.track_name,
});

interface NowValue {
  username: string;
  facts: PlayFact[];
  /** What the first block shows; `ts` is null while it's playing. */
  shown: { meta: Metadata; ts: number | null; listen: Listen | null } | null;
  /** The listens before it, newest first. */
  before: Listen[];
  onEdited: (listen: Listen, edit: { track: string; artist: string; release: string | null }) => void;
}

const NowContext = createContext<NowValue | null>(null);

export function useNow(): NowValue {
  const value = useContext(NowContext);
  if (!value) throw new Error("useNow() outside <NowProvider>");
  return value;
}

/**
 * The overview's "now" blocks (`now`, `before`) read one state, so the track
 * in the first is never repeated in the second. Painted from the cached
 * history, then kept current by the browser: no upstream call holds the page.
 */
export function NowProvider({
  username,
  initialListens,
  facts,
  children,
}: {
  username: string;
  initialListens: Listen[];
  facts: PlayFact[];
  children: ReactNode;
}) {
  const { listen: playing, ended } = usePlayingNow(username, null);
  const [listens, setListens] = useRecentListens(username, initialListens);

  const value = useMemo<NowValue>(() => {
    const newest = listens[0] ?? null;
    const isNewest = (meta: Metadata) => !!newest && sameTrack(trackOf(newest.track_metadata), trackOf(meta));
    let shown: NowValue["shown"] = newest
      ? { meta: newest.track_metadata, ts: newest.listened_at, listen: newest }
      : null;
    let before = listens.slice(1);
    if (playing) {
      shown = { meta: playing.track_metadata, ts: null, listen: null };
      // Some players submit the listen before the track ends: not shown twice.
      if (!isNewest(playing.track_metadata)) before = listens;
    } else if (ended && !isNewest(ended.listen.track_metadata) && ended.at > (newest?.listened_at ?? 0)) {
      // Just stopped, not submitted yet.
      shown = { meta: ended.listen.track_metadata, ts: ended.at, listen: null };
      before = listens;
    }
    return {
      username,
      facts,
      shown,
      before,
      onEdited: (listen, edit) =>
        setListens((prev) => prev.map((l) => (listenRowKey(l) === listenRowKey(listen) ? editedListen(l, edit) : l))),
    };
  }, [username, facts, listens, playing, ended, setListens]);

  return <NowContext.Provider value={value}>{children}</NowContext.Provider>;
}
