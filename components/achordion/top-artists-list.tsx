import Link from "next/link";
import { CachedArtistAvatar } from "./cached-artist-avatar";
import { artistHref } from "@/lib/entity-links";
import { distinctArtistColors } from "@/lib/artist-color";
import { useFormatter, useTranslations } from "next-intl";

interface ArtistEntry {
  artist_name: string;
  artist_mbid?: string | null;
  listen_count: number;
}

export function TopArtistsList({ artists, bare = false }: { artists: ArtistEntry[]; bare?: boolean }) {
  const t = useTranslations("Stats");
  const format = useFormatter();
  if (artists.length === 0) {
    return (
      <p className="text-muted-foreground py-8 text-center text-sm">
        {t("noTopArtists")}
      </p>
    );
  }
  const max = artists[0]?.listen_count ?? 1;
  const colors = distinctArtistColors(
    artists.map((a) => ({ mbid: a.artist_mbid, name: a.artist_name })),
  );
  return (
    <ol className={bare ? "divide-border/60 divide-y" : "border-border/60 divide-border/60 divide-y rounded-xl border px-4"}>
      {artists.map((a, i) => {
        const pct = Math.round((a.listen_count / max) * 100);
        return (
          <li
            key={`${a.artist_mbid ?? a.artist_name}-${i}`}
            className="relative flex h-16 items-center gap-3"
          >
            <span className="text-muted-foreground w-5 shrink-0 text-xs tabular-nums">
              {i + 1}
            </span>
            <CachedArtistAvatar
              mbid={a.artist_mbid ?? null}
              name={a.artist_name}
              className="size-10 shrink-0"
              fallbackClassName="text-xs"
              width={128}
              color={colors[i]}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                <Link
                  href={artistHref({
                    mbid: a.artist_mbid,
                    name: a.artist_name,
                  })}
                  prefetch={false} className="hover:underline"
                >
                  {a.artist_name}
                </Link>
              </p>
              <div className="bg-muted mt-1.5 h-1 w-full overflow-hidden rounded-full">
                {/* Bars in the theme's primary: the avatar already carries the artist's colour. */}
                <div
                  className="animate-grow-x bg-primary h-full"
                  style={{ width: `${pct}%`, ["--grow-i" as string]: i }}
                />
              </div>
            </div>
            <span className="text-muted-foreground shrink-0 tabular-nums text-xs">
              {format.number(a.listen_count)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
