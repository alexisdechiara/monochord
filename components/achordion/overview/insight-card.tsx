import Link from "next/link";
import { Sparkles } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import type { Insight, InsightArtist } from "@/lib/daily-insight";
import { artistHref } from "@/lib/entity-links";

const linkClass = "font-medium underline-offset-4 hover:underline inline-block pointer-coarse:py-1";

/** One sentence about the owner's listening, chosen for today (`dailyInsight`). */
export function InsightCard({ insight }: { insight: Insight }) {
  const t = useTranslations("Overview.insight");
  const format = useFormatter();
  const artistTag = (a: InsightArtist) =>
    function ArtistLink(chunks: React.ReactNode) {
      return (
        <Link href={artistHref({ mbid: a.mbid, name: a.name })} prefetch={false} className={linkClass}>
          {chunks}
        </Link>
      );
    };

  let sentence: React.ReactNode;
  switch (insight.id) {
    case "streakRecord":
      sentence = t("streakRecord", { left: insight.left, longest: insight.longest });
      break;
    case "streakIsRecord":
      sentence = t("streakIsRecord", { days: insight.days });
      break;
    case "weekChange":
      sentence = t("weekChange", {
        count: insight.count,
        up: insight.percent > 0 ? "yes" : "no",
        percent: Math.abs(insight.percent),
      });
      break;
    case "onThisDay":
      sentence = t.rich("onThisDay", { years: insight.years, name: insight.artist.name, artist: artistTag(insight.artist) });
      break;
    case "anniversary":
      sentence = t.rich("anniversary", { years: insight.years, name: insight.artist.name, artist: artistTag(insight.artist) });
      break;
    case "rediscover":
      sentence = t.rich("rediscover", {
        name: insight.artist.name,
        count: insight.count,
        date: format.dateTime(new Date(insight.lastTs * 1000), { month: "long", year: "numeric" }),
        artist: artistTag(insight.artist),
      });
      break;
    case "topShare":
      sentence = t.rich("topShare", { name: insight.artist.name, percent: insight.percent, artist: artistTag(insight.artist) });
      break;
    case "peakHour":
      sentence = t("peakHour", { hour: insight.hour });
      break;
  }

  return (
    <section
      id="insight"
      aria-labelledby="insight-title"
      className="animate-rise border-border/60 bg-card flex min-w-0 items-start gap-3 overflow-hidden rounded-xl border p-4 sm:items-center sm:p-5"
    >
      <span aria-hidden className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-full">
        <Sparkles className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="insight-title" className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          {t("title")}
        </h2>
        <p className="mt-0.5 text-sm text-pretty sm:text-base">{sentence}</p>
      </div>
    </section>
  );
}
