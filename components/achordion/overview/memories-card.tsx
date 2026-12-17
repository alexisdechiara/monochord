import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { CachedArtistAvatar } from "../cached-artist-avatar";
import { artistHref, recordingHref } from "@/lib/entity-links";
import { artistColor } from "@/lib/artist-color";
import type { ArtistAnniversary, OnThisDayYear } from "@/lib/listening-memories";
import { CardNotice } from "./overview-card";

const linkClass = "hover:underline inline-block pointer-coarse:py-1";

/** "On this day" in earlier years, then artists whose first listen has its anniversary this week. */
export function MemoriesBody({
  days,
  anniversaries,
}: {
  days: OnThisDayYear[];
  anniversaries: ArtistAnniversary[];
}) {
  const t = useTranslations("Overview.memories");
  const format = useFormatter();
  if (days.length === 0 && anniversaries.length === 0) {
    return <CardNotice>{t("empty")}</CardNotice>;
  }
  return (
    <div className="flex flex-col gap-5">
      {days.length > 0 && (
        <section aria-labelledby="memories-days">
          <h3 id="memories-days" className="text-muted-foreground mb-2 text-xs font-medium uppercase tracking-wide">
            {t("onThisDay")}
          </h3>
          <ol className="divide-border/60 divide-y">
            {days.slice(0, 4).map((d) => {
              const artist = d.artists[0];
              const track = d.tracks[0];
              return (
                <li key={d.year} className="flex flex-col gap-0.5 py-2.5">
                  <p className="text-sm font-medium">
                    {t("yearsAgo", { years: d.yearsAgo, year: d.year })}
                    <span className="text-muted-foreground font-normal">
                      {" · "}
                      {t("listens", { count: d.count })}
                    </span>
                  </p>
                  <p className="text-muted-foreground min-w-0 truncate text-xs pointer-coarse:text-sm">
                    {artist && (
                      <Link
                        href={artistHref({ mbid: artist.artist_mbid, name: artist.artist_name })}
                        prefetch={false}
                        className={linkClass}
                      >
                        {artist.artist_name}
                      </Link>
                    )}
                    {track && (
                      <>
                        {" · "}
                        <Link
                          href={recordingHref({
                            mbid: track.recording_mbid,
                            artist: track.artist_name,
                            title: track.track_name,
                          })}
                          prefetch={false}
                          className={linkClass}
                        >
                          {track.track_name}
                        </Link>
                      </>
                    )}
                  </p>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {anniversaries.length > 0 && (
        <section aria-labelledby="memories-anniversaries">
          <h3
            id="memories-anniversaries"
            className="text-muted-foreground mb-2 text-xs font-medium uppercase tracking-wide"
          >
            {t("anniversaries")}
          </h3>
          <ul className="divide-border/60 divide-y">
            {anniversaries.map((a) => (
              <li key={a.artist_mbid ?? a.artist_name} className="flex items-center gap-3 py-2.5">
                <CachedArtistAvatar
                  mbid={a.artist_mbid}
                  name={a.artist_name}
                  className="size-9 shrink-0"
                  fallbackClassName="text-xs"
                  width={128}
                  color={artistColor({ mbid: a.artist_mbid, name: a.artist_name })}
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
                    {t("anniversary", { years: a.years, inDays: a.inDays })}
                    {" · "}
                    {t("since", {
                      date: format.dateTime(new Date(a.firstTs * 1000), { dateStyle: "medium" }),
                    })}
                  </p>
                </div>
                <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                  {format.number(a.listen_count)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
