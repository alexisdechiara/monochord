import type { ReactNode } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { CachedArtistAvatar } from "@/components/achordion/cached-artist-avatar";
import { artistHref } from "@/lib/entity-links";
import type { OnThisDayYear } from "@/lib/listening-memories";
import type { ListeningRecords } from "@/lib/listening-records";

const linkClass = "text-foreground inline-block underline-offset-4 hover:underline pointer-coarse:py-1";

function Box({ label, value, hint, picture }: { label: string; value: ReactNode; hint?: ReactNode; picture?: ReactNode }) {
  return (
    <section className="border-border/60 bg-card flex min-w-0 flex-1 items-center gap-4 rounded-xl border p-4 sm:p-5">
      {picture}
      <div className="min-w-0">
        <h2 className="text-muted-foreground text-sm">{label}</h2>
        <p className="mt-1 text-xl font-semibold tracking-tight text-balance break-words sm:text-2xl">{value}</p>
        {hint && <p className="text-muted-foreground mt-1 text-sm">{hint}</p>}
      </div>
    </section>
  );
}

/** Three things from the whole history: the longest streak, an artist on repeat, this day in an earlier year. */
export function Highlights({ records, memory }: { records: ListeningRecords; memory: OnThisDayYear | undefined }) {
  const t = useTranslations("Overview");
  const format = useFormatter();
  const day = (key: string) =>
    format.dateTime(new Date(`${key}T12:00:00Z`), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const { longest, artistLoop } = records;
  const artist = memory?.artists[0];
  return (
    <div className="@container h-full">
      {/* A column beside the map; a row when the block has the whole width. */}
      <div className="flex h-full flex-col gap-(--page-gap) @3xl:flex-row">
      {longest && (
        <Box
          label={t("records.longest")}
          value={t("records.days", { count: longest.days })}
          hint={t("records.range", { from: day(longest.from), to: day(longest.to) })}
        />
      )}
      {artistLoop && (
        <Box
          label={t("records.artistLoop")}
          value={t("records.inARow", { count: artistLoop.count })}
          hint={
            <>
              <Link
                href={artistHref({ mbid: artistLoop.artistMbid, name: artistLoop.artist })}
                prefetch={false}
                className={linkClass}
              >
                {artistLoop.artist}
              </Link>
              {" · "}
              {day(artistLoop.date)}
            </>
          }
        />
      )}
      {memory && artist && (
        <Box
          label={t("memoryLabel", { years: memory.yearsAgo })}
          value={
            <Link href={artistHref({ mbid: artist.artist_mbid, name: artist.artist_name })} prefetch={false} className={linkClass}>
              {artist.artist_name}
            </Link>
          }
          hint={t("listensCount", { count: artist.listen_count })}
          picture={
            <CachedArtistAvatar
              mbid={artist.artist_mbid ?? null}
              name={artist.artist_name}
              className="size-14 shrink-0"
              width={128}
            />
          }
        />
      )}
      </div>
    </div>
  );
}
