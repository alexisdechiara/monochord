import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { OverviewCard } from "@/components/achordion/overview/overview-card";
import { relationsFigure, type FigureShape } from "@/lib/relations-picture-server";
import type { RelationsPicture } from "@/lib/relations-picture";
import { cn } from "@/lib/utils";

/** Under 800 px wide, only this many galaxies keep their name. */
const MEDIUM_TITLES = 6;

function Figure({ picture, shape, version, className }: { picture: RelationsPicture; shape: FigureShape; version: number; className: string }) {
  const { width, height, galaxies } = picture;
  return (
    <div className={cn("relative", className)} style={{ aspectRatio: `${width} / ${height}` }}>
      {/* Our own vector file, sized by the box. The hidden shape is never downloaded: `lazy` waits for a box. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/og/relations.svg?shape=${shape}&v=${version}`}
        alt=""
        width={width}
        height={height}
        loading="lazy"
        className="absolute inset-0 size-full"
      />
      {galaxies.map((title, i) => (
        <span
          key={title.text}
          aria-hidden
          className={cn(
            "absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 text-xs font-medium whitespace-nowrap text-white [text-shadow:0_0_4px_#0c0c12,0_0_4px_#0c0c12]",
            shape === "wide" && i >= MEDIUM_TITLES && "@max-[800px]:hidden",
          )}
          style={{ left: `${((title.x + title.w / 2) / width) * 100}%`, top: `${((title.y + title.h / 2) / height) * 100}%` }}
        >
          <span className="size-2 shrink-0 rounded-full" style={{ background: title.color }} />
          {title.text}
        </span>
      ))}
    </div>
  );
}

/**
 * The Relations map in miniature, drawn on the server: no WebGL and no
 * script on the overview. Nothing is shown until there is a map.
 */
export async function RelationsCard() {
  const [t, wide, compact] = await Promise.all([
    getTranslations("Overview.relations"),
    relationsFigure("wide").catch(() => null),
    relationsFigure("compact").catch(() => null),
  ]);
  if (!wide || !compact) return null;
  const { graph } = wide;
  return (
    <OverviewCard id="relations" title={t("title")} subtitle={t("subtitle", { count: graph.nodes.length })}>
      {/* The card's own width picks the shape: phones, and a block a third of the page wide. */}
      <Link
        href="/relations"
        prefetch={false}
        className="group focus-visible:ring-ring @container relative block overflow-hidden rounded-lg bg-[#0c0c12] outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
      >
        <Figure picture={wide.picture} shape="wide" version={graph.builtAt} className="@max-[480px]:hidden" />
        <Figure picture={compact.picture} shape="compact" version={graph.builtAt} className="@min-[480px]:hidden" />
        <span className="absolute right-2 bottom-2 inline-flex items-center gap-1.5 rounded-md bg-[#1c1c27] px-2.5 py-1.5 text-xs font-medium text-white ring-1 ring-white/10 transition-colors group-hover:bg-[#2a2a38] pointer-coarse:py-2.5">
          {t("open")}
          <ArrowRight className="size-3.5" aria-hidden />
        </span>
      </Link>
    </OverviewCard>
  );
}
