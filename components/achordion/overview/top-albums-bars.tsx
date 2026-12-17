import Link from "next/link";
import { useFormatter } from "next-intl";
import { CoverArt } from "@/components/achordion/cover-art";
import { caaReleaseGroupUrl } from "@/lib/clients/coverart";
import { artistHref, releaseGroupHref } from "@/lib/entity-links";
import type { AlbumTop } from "@/lib/listen-aggregate";

function coverFor(a: AlbumTop): string | null {
  if (a.caa_release_mbid && a.caa_id) {
    return `https://archive.org/download/mbid-${a.caa_release_mbid}/mbid-${a.caa_release_mbid}-${a.caa_id}_thumb250.jpg`;
  }
  return a.release_group_mbid ? caaReleaseGroupUrl(a.release_group_mbid, 250) : null;
}

/** Ranked albums: cover, title, artist and a monochrome bar. */
export function TopAlbumsBars({ albums }: { albums: AlbumTop[] }) {
  const format = useFormatter();
  const max = albums[0]?.listen_count ?? 1;
  return (
    <ol className="divide-border/60 divide-y">
      {albums.map((a, i) => (
        <li key={`${a.release_group_mbid ?? a.release_group_name}-${i}`} className="flex items-center gap-3 py-2.5 pointer-coarse:py-3">
          <span className="text-muted-foreground w-5 shrink-0 text-xs tabular-nums">{i + 1}</span>
          <CoverArt
            src={coverFor(a)}
            alt={a.release_group_name}
            size={40}
            fallbackArtist={a.artist_name}
            fallbackAlbum={a.release_group_name}
            fallbackMbid={a.release_group_mbid}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">
              <Link
                href={releaseGroupHref({ mbid: a.release_group_mbid, artist: a.artist_name, title: a.release_group_name })}
                prefetch={false}
                className="hover:underline"
              >
                {a.release_group_name}
              </Link>
            </p>
            <p className="text-muted-foreground truncate text-xs">
              <Link
                href={artistHref({ mbid: a.artist_mbids[0], name: a.artist_name })}
                prefetch={false}
                className="hover:text-foreground"
              >
                {a.artist_name}
              </Link>
            </p>
            <div className="bg-muted mt-1.5 h-1 w-full overflow-hidden rounded-full">
              <div className="animate-grow-x bg-chart-1 h-full" style={{ width: `${Math.round((a.listen_count / max) * 100)}%` }} />
            </div>
          </div>
          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{format.number(a.listen_count)}</span>
        </li>
      ))}
    </ol>
  );
}
