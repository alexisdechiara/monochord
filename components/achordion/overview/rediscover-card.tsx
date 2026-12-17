import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { CachedArtistAvatar } from "../cached-artist-avatar";
import { artistHref } from "@/lib/entity-links";
import { distinctArtistColors } from "@/lib/artist-color";
import type { Rediscovery } from "@/lib/listening-memories";
import { CardNotice } from "./overview-card";

/** Artists played a lot, then left aside for months. */
export function RediscoverBody({ artists }: { artists: Rediscovery[] }) {
  const t = useTranslations("Overview.rediscover");
  const format = useFormatter();
  if (artists.length === 0) return <CardNotice>{t("empty")}</CardNotice>;
  const colors = distinctArtistColors(artists.map((a) => ({ mbid: a.artist_mbid, name: a.artist_name })));
  return (
    <ul className="divide-border/60 divide-y">
      {artists.map((a, i) => (
        <li key={a.artist_mbid ?? a.artist_name} className="flex items-center gap-3 py-2.5">
          <CachedArtistAvatar
            mbid={a.artist_mbid}
            name={a.artist_name}
            className="size-9 shrink-0"
            fallbackClassName="text-xs"
            width={128}
            color={colors[i]}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">
              <Link
                href={artistHref({ mbid: a.artist_mbid, name: a.artist_name })}
                prefetch={false}
                className="hover:underline"
              >
                {a.artist_name}
              </Link>
            </p>
            <p className="text-muted-foreground truncate text-xs">
              {t("lastPlayed", {
                date: format.dateTime(new Date(a.lastTs * 1000), { month: "long", year: "numeric" }),
              })}
            </p>
          </div>
          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
            {t("listens", { count: a.listen_count })}
          </span>
        </li>
      ))}
    </ul>
  );
}
