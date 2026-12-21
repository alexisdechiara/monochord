import type { ReactNode } from "react";
import Link from "next/link";
import { Flame, Trophy, CalendarDays, Clock, Repeat, Repeat1 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import type { ListeningRecords } from "@/lib/listening-records";
import { artistHref, recordingHref } from "@/lib/entity-links";
import { cn } from "@/lib/utils";
import { SegmentedMeter } from "@/components/ui/segmented-meter";

function Tile({
  icon,
  label,
  value,
  hint,
  accent = false,
  extra,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  accent?: boolean;
  /** Optional picture under the value (a meter). */
  extra?: ReactNode;
}) {
  return (
    <li
      className={cn(
        "border-border/60 flex min-w-0 flex-col rounded-lg border p-3",
        accent && "border-chart-1/40 bg-chart-1/5",
      )}
    >
      <p className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs font-medium">
        <span className="shrink-0" aria-hidden>
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </p>
      <p className="mt-1 truncate text-xl font-semibold tracking-tight tabular-nums">{value}</p>
      {extra ? <div className="mt-2">{extra}</div> : null}
      {hint && <p className="text-muted-foreground mt-0.5 line-clamp-2 min-w-0 text-xs break-words @2xl:line-clamp-1">{hint}</p>}
    </li>
  );
}

const linkClass =
  "text-foreground underline-offset-4 hover:underline inline-block pointer-coarse:py-1";

/**
 * Streaks and all-time records, from the whole history. Server-rendered
 * (no client JS): six tiles, two columns, three once the block is wide
 * enough (container query, so it follows the width set in Admin › Layout).
 */
export function RecordsGrid({ records }: { records: ListeningRecords }) {
  const t = useTranslations("Overview.records");
  const format = useFormatter();
  const day = (key: string) =>
    format.dateTime(new Date(`${key}T12:00:00Z`), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const r = records;

  const hours = (ms: number) => {
    const h = Math.floor(ms / 3_600_000);
    const m = Math.round((ms % 3_600_000) / 60_000);
    return t("duration", { hours: h, minutes: m });
  };

  return (
    <div className="@container">
      <ul className="grid grid-cols-2 gap-2 @2xl:grid-cols-3 @2xl:gap-3">
        <Tile
          accent
          icon={<Flame className="size-3.5" />}
          label={t("current")}
          value={t("days", { count: r.current.days })}
          extra={
            r.longest && r.longest.days > 1 ? (
              <SegmentedMeter
                value={r.current.days}
                max={r.longest.days}
                segments={Math.min(r.longest.days, 20)}
                label={t("currentVsLongest")}
              />
            ) : undefined
          }
          hint={
            r.current.days === 0
              ? t("currentNone")
              : r.current.today
                ? t("currentSince", { date: day(r.current.from) })
                : t("currentKeep")
          }
        />
        <Tile
          icon={<Trophy className="size-3.5" />}
          label={t("longest")}
          value={r.longest ? t("days", { count: r.longest.days }) : "—"}
          hint={r.longest ? t("range", { from: day(r.longest.from), to: day(r.longest.to) }) : undefined}
        />
        <Tile
          icon={<CalendarDays className="size-3.5" />}
          label={t("biggestDay")}
          value={r.biggestDay ? t("listens", { count: r.biggestDay.count }) : "—"}
          hint={r.biggestDay ? day(r.biggestDay.date) : undefined}
        />
        <Tile
          icon={<Clock className="size-3.5" />}
          label={t("longestDay")}
          value={r.longestDay ? hours(r.longestDay.ms) : "—"}
          hint={
            r.longestDay
              ? r.longestDay.estimated
                ? t("estimated", { date: day(r.longestDay.date) })
                : day(r.longestDay.date)
              : undefined
          }
        />
        <Tile
          icon={<Repeat className="size-3.5" />}
          label={t("artistLoop")}
          value={r.artistLoop ? t("inARow", { count: r.artistLoop.count }) : "—"}
          hint={
            r.artistLoop ? (
              <>
                <Link
                  prefetch={false}
                  href={artistHref({ mbid: r.artistLoop.artistMbid, name: r.artistLoop.artist })}
                  className={linkClass}
                >
                  {r.artistLoop.artist}
                </Link>
                {" · "}
                {day(r.artistLoop.date)}
              </>
            ) : undefined
          }
        />
        <Tile
          icon={<Repeat1 className="size-3.5" />}
          label={t("trackLoop")}
          value={r.trackLoop ? t("inARow", { count: r.trackLoop.count }) : "—"}
          hint={
            r.trackLoop ? (
              <>
                <Link
                  prefetch={false}
                  href={recordingHref({
                    mbid: r.trackLoop.recordingMbid,
                    artist: r.trackLoop.artist,
                    title: r.trackLoop.track ?? "",
                  })}
                  className={linkClass}
                >
                  {r.trackLoop.track}
                </Link>
                {" · "}
                <Link
                  prefetch={false}
                  href={artistHref({ mbid: r.trackLoop.artistMbid, name: r.trackLoop.artist })}
                  className={linkClass}
                >
                  {r.trackLoop.artist}
                </Link>
              </>
            ) : undefined
          }
        />
      </ul>
    </div>
  );
}
