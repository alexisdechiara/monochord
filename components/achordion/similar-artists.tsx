import Link from "next/link";
import { useTranslations } from "next-intl";
import type { SimilarArtist } from "@/lib/clients/listenbrainz";
import { CachedArtistAvatar } from "./cached-artist-avatar";

/**
 * Similar-artist grid. Avatars load client-side through
 * `/api/artist-image` (disk-cached), so the artist page's render never
 * waits on one MusicBrainz call per card.
 */
export function SimilarArtists({ artists }: { artists: SimilarArtist[] }) {
  const t = useTranslations("Entity");
  if (artists.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {artists.map((a) => (
        <Link
          key={a.artist_mbid}
          href={`/artist/${a.artist_mbid}`}
          prefetch={false}
          className="border-border/60 hover:border-foreground/30 hover:bg-muted/30 group flex min-w-0 items-center gap-3 rounded-xl border p-4 transition-colors"
        >
          <CachedArtistAvatar
            mbid={a.artist_mbid}
            name={a.name}
            className="size-12 shrink-0"
            fallbackClassName="text-sm"
            width={128}
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{a.name}</p>
            {a.comment ? (
              <p className="text-muted-foreground/80 mt-0.5 line-clamp-2 text-xs leading-5">
                {a.comment}
              </p>
            ) : (
              a.type && (
                <p className="text-muted-foreground/70 mt-0.5 text-xs">
                  {t.has(`artistType.${a.type}`) ? t(`artistType.${a.type}`) : a.type}
                </p>
              )
            )}
          </div>
        </Link>
      ))}
    </div>
  );
}
