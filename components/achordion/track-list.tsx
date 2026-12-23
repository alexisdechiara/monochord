import Link from "next/link";
import type { ReleaseDetail, Track } from "@/lib/clients/musicbrainz";
import { formatArtistCredit } from "@/lib/clients/musicbrainz";
import { recordingHref } from "@/lib/entity-links";
import { ArtistCreditLinks } from "./artist-credit-links";
import { TrackActionsMenuSlot } from "./track-actions-menu-slot";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/** MusicBrainz's special "Various Artists" entity. */
const VARIOUS_ARTISTS_MBID = "89ad4ac3-39f7-470e-963a-56509c546377";

/**
 * True when each track's artist matters more than the release-level
 * artist credit — compilations and Various Artists releases. We
 * surface a per-track artist column on these so users can browse
 * who's actually performing each track.
 */
function isVariousArtistsRelease(release: ReleaseDetail): boolean {
  const credits = release["artist-credit"] ?? [];
  for (const c of credits) {
    if (c.artist?.id === VARIOUS_ARTISTS_MBID) return true;
    if (c.name.toLowerCase() === "various artists") return true;
  }
  const rg = release["release-group"];
  if (rg?.["secondary-types"]?.includes("Compilation")) return true;
  return false;
}

function formatLength(ms?: number | null): string {
  if (!ms || ms <= 0) return "—";
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

interface TrackListProps {
  release: ReleaseDetail;
  /** Optional listen-count map keyed by recording MBID. */
  listenCounts?: Map<string, number>;
  /** The owner's listens per recording MBID: shown as bars, instead of `listenCounts`. */
  ownerCounts?: Map<string, number> | null;
}

function TrackRow({
  track,
  listenCount,
  ownerShare,
  fallbackArtist,
  showArtist,
  releaseMbid,
}: {
  track: Track;
  listenCount?: number;
  /** Bar length, 0-1, against the album's most played track. */
  ownerShare?: number;
  fallbackArtist: string;
  showArtist: boolean;
  releaseMbid: string;
}) {
  const format = useFormatter();
  const recordingMbid = track.recording?.id;
  const credit = formatArtistCredit(track["artist-credit"]);
  const artist = credit.name || fallbackArtist;
  return (
    <li className="group flex items-center gap-3 py-2.5 sm:gap-4">
      <span className="text-muted-foreground w-8 shrink-0 text-center text-xs tabular-nums">
        {track.number ?? track.position ?? ""}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          <Link
            href={recordingHref({
              mbid: recordingMbid,
              artist,
              title: track.title,
            })}
            className="hover:underline"
          >
            {track.title}
          </Link>
        </p>
        {showArtist && credit.parts.length > 0 && (
          <p className="text-muted-foreground truncate text-xs">
            <ArtistCreditLinks parts={credit.parts} />
          </p>
        )}
      </div>
      {ownerShare !== undefined && (
        <span aria-hidden className="bg-muted hidden h-1.5 w-28 shrink-0 overflow-hidden rounded-full sm:block lg:w-44">
          <span className="bg-chart-1 block h-full rounded-full" style={{ width: `${ownerShare * 100}%` }} />
        </span>
      )}
      {/* Always render the listen-count cell — even when undefined
          we keep the slot so neighboring columns (link icon /
          duration / overflow) don't shift left/right between rows
          based on whether a particular track has a count or not.
          The minimum width + `text-right` also pin the cell width so
          digit-length variance doesn't drift the icon column. */}
      <span
        aria-hidden={listenCount === undefined}
        className={cn("text-muted-foreground/80 shrink-0 text-right text-xs tabular-nums", ownerShare === undefined ? "min-w-[7ch]" : "min-w-[4ch]")}
      >
        {listenCount !== undefined ? format.number(listenCount) : ""}
      </span>
      <span className="text-muted-foreground shrink-0 tabular-nums text-xs">
        {formatLength(track.length ?? track.recording?.length)}
      </span>
      <TrackActionsMenuSlot
        track={{
          recordingMbid: recordingMbid ?? null,
          trackName: track.title,
          artistName: artist,
          // Album tracklist context is the abstract release group, but
          // the row is bound to a specific release/edition — pass that
          // release MBID through so Pin/Recommend send the same edition
          // the user is looking at.
          releaseMbid,
        }}
      />
    </li>
  );
}

export function TrackList({ release, listenCounts, ownerCounts }: TrackListProps) {
  const t = useTranslations("Entity");
  const media = release.media ?? [];
  if (media.length === 0 || media.every((m) => !m.tracks?.length)) {
    return (
      <p className="text-muted-foreground text-sm">
        {t("noTracklistShort")}
      </p>
    );
  }
  const showDiscHeading = media.length > 1;
  const fallbackArtist = formatArtistCredit(release["artist-credit"]).name;
  const showArtist = isVariousArtistsRelease(release);
  const counts = ownerCounts ?? listenCounts;
  const ownerMax = ownerCounts ? Math.max(1, ...ownerCounts.values()) : 1;
  return (
    <div className="border-border/60 rounded-xl border px-4">
      {media.map((medium, i) => (
        <div key={i}>
          {showDiscHeading && (
            <p className="text-muted-foreground/70 mt-3 mb-1 text-xs tracking-wide uppercase">
              {medium.format ?? t("disc")} {medium.position ?? i + 1}
              {medium.title ? ` · ${medium.title}` : ""}
            </p>
          )}
          <ol className="divide-border/60 divide-y">
            {(medium.tracks ?? []).map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                fallbackArtist={fallbackArtist}
                showArtist={showArtist}
                releaseMbid={release.id}
                listenCount={
                  track.recording?.id
                    ? counts?.get(track.recording.id)
                    : undefined
                }
                ownerShare={
                  ownerCounts ? (ownerCounts.get(track.recording?.id ?? "") ?? 0) / ownerMax : undefined
                }
              />
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}
