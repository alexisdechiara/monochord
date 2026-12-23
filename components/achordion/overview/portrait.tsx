import { Suspense } from "react";
import { ListenerArchetypeChips } from "@/components/achordion/listener-archetype-chips";
import { ListenerBioRow } from "@/components/achordion/listener-bio-row";
import { ListenerMilestones } from "@/components/achordion/listener-milestones";
import { NowPlayingDisc } from "@/components/achordion/now-playing-disc";
import { nowSeconds } from "@/lib/listen-aggregate";
import type { StoredListen } from "@/lib/listen-history-core";
import { currentStreakDays } from "@/lib/listening-records";
import { listenerPortrait } from "@/lib/listener-portrait";
import { displayTimeZone } from "@/lib/display-timezone";
import { getProfileDescription } from "@/lib/profile-description";

/**
 * Who is listening: the owner's own description (Admin › Instance), the
 * template-written portrait, and the archetype and milestone chips.
 * `disc` adds the now-playing record, for an arrangement without the `now`
 * block, so that the current track is always somewhere on the page.
 */
export function Portrait({
  name,
  listens,
  complete,
  disc,
}: {
  name: string;
  listens: StoredListen[];
  /** The whole history is on disk. */
  complete: boolean;
  disc: boolean;
}) {
  const description = getProfileDescription();
  const now = nowSeconds();
  const tz = displayTimeZone();
  // From the history when there is one (artists keyed by name, so one artist
  // never shows twice); ListenBrainz statistics before the first sync.
  const portrait = listens.length ? listenerPortrait(listens, now, tz, complete) : null;
  const newest = listens[0];
  return (
    <div className="flex flex-col gap-4 py-2 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-2 empty:hidden">
        {description && (
          <p lang={description.lang} className="max-w-2xl text-sm leading-6 break-words whitespace-pre-line">
            {description.text}
          </p>
        )}
        <Suspense fallback={null}>
          <ListenerBioRow name={name} artists={portrait?.spinning} />
        </Suspense>
        {/* Each child renders bare `<li>` elements, so they wrap as one strip. */}
        <ul className="flex flex-wrap gap-1.5 empty:hidden">
          <Suspense fallback={null}>
            <ListenerArchetypeChips name={name} archetypes={portrait?.archetypes} />
          </Suspense>
          <Suspense fallback={null}>
            {/* "Since" is said by the all-time heading when the history knows it. */}
            <ListenerMilestones
              name={name}
              omit={listens.length ? ["listeningSince"] : []}
              streakDays={listens.length ? currentStreakDays(listens, now, tz) : undefined}
            />
          </Suspense>
        </ul>
      </div>
      {disc && (
        <NowPlayingDisc
          username={name}
          initialListen={null}
          lastListen={
            newest
              ? {
                  ts: newest.ts,
                  track: newest.track,
                  artist: newest.artist,
                  recordingMbid: newest.recordingMbid,
                  artistMbid: newest.artistMbids[0] ?? null,
                }
              : null
          }
        />
      )}
    </div>
  );
}
