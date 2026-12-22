import { getTranslations } from "next-intl/server";
import { OverviewCard } from "@/components/achordion/overview/overview-card";
import { RelationsPreview } from "@/components/achordion/relations/relations-preview";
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
 * The Relations map in miniature. A still picture drawn on the server at
 * first; the live map takes its place once the visitor reaches for it
 * (`RelationsPreview`). Nothing is shown until there is a map.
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
      <RelationsPreview>
        <Figure picture={wide.picture} shape="wide" version={graph.builtAt} className="@max-[480px]:hidden" />
        <Figure picture={compact.picture} shape="compact" version={graph.builtAt} className="@min-[480px]:hidden" />
      </RelationsPreview>
    </OverviewCard>
  );
}
