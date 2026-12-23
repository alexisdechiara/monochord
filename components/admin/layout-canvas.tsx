"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { WIDTH_COLUMNS, isCustomBlock, moveBlock, packRows, visibleBlocks, type Block, type PageLayout } from "@/lib/page-layout";
import { cn } from "@/lib/utils";

export type CanvasView = "large" | "phone";

/** A stand-in for what a block shows, in a 200 x 40 box. */
const ART = {
  bars: "M0 40V24h22v16zM30 40V10h22v30zM60 40V18h22v22zM90 40V4h22v36zM120 40V14h22v26zM150 40V20h22v20zM178 40V8h22v32z",
  lines: "M0 4h190v5H0zM0 18h150v5H0zM0 32h110v5H0z",
  tiles: "M0 0h44v40H0zM52 0h44v40H52zM104 0h44v40h-44zM156 0h44v40h-44z",
} as const;

const KIND: Record<string, keyof typeof ART> = {
  now: "tiles",
  week: "bars",
  kpis: "tiles",
  calendar: "bars",
  months: "bars",
  hours: "bars",
  genres: "bars",
  records: "tiles",
  "top-albums": "tiles",
  "world-map": "tiles",
  relations: "tiles",
  releases: "tiles",
  rediscover: "tiles",
};
/** Blocks that only write a heading on the page. */
const HEADINGS = new Set(["year", "all-time"]);

/** The page in miniature: each box is a block to click or drag. */
export function LayoutCanvas({
  layout,
  view,
  selected,
  name,
  onSelect,
  onChange,
}: {
  layout: PageLayout;
  view: CanvasView;
  selected: string | null;
  name: (b: Block) => string;
  onSelect: (id: string) => void;
  onChange: (next: PageLayout) => void;
}) {
  const t = useTranslations("Admin.layout.preview");
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const shown = visibleBlocks(layout);
  const rows = view === "large" ? packRows(shown) : shown.map((b) => [b]);
  const indexOf = (id: string) => layout.blocks.findIndex((b) => b.id === id);

  function box(b: Block) {
    const heading = HEADINGS.has(b.id);
    const off = view === "phone" && !b.mobile;
    return (
      // Not a <button>: Firefox doesn't let one be dragged.
      <div
        key={b.id}
        role="button"
        tabIndex={0}
        aria-pressed={selected === b.id}
        data-layout-block={b.id}
        draggable
        onClick={() => onSelect(b.id)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          onSelect(b.id);
        }}
        onDragStart={(e) => {
          // Firefox starts a drag only when it carries something.
          e.dataTransfer.setData("text/plain", b.id);
          e.dataTransfer.effectAllowed = "move";
          setDrag(b.id);
          onSelect(b.id);
        }}
        onDragOver={(e) => {
          if (!drag) return;
          e.preventDefault();
          if (over !== b.id) setOver(b.id);
        }}
        onDrop={(e) => {
          if (!drag) return;
          e.preventDefault();
          onChange(moveBlock(layout, indexOf(drag), indexOf(b.id)));
          setDrag(null);
          setOver(null);
        }}
        onDragEnd={() => {
          setDrag(null);
          setOver(null);
        }}
        style={view === "large" ? { flex: `${WIDTH_COLUMNS[b.width]} 1 0` } : undefined}
        className={cn(
          "bg-card focus-visible:ring-ring/50 flex min-w-0 cursor-pointer flex-col justify-between gap-3 rounded-xl border-2 p-2.5 text-left text-xs font-medium outline-none select-none focus-visible:ring-3 sm:p-3 sm:text-sm",
          heading ? "min-h-11 justify-center" : "min-h-20 sm:min-h-24",
          selected === b.id ? "border-primary" : "hover:border-border border-transparent",
          over === b.id && drag !== b.id && "border-primary border-dashed",
          drag === b.id && "opacity-50",
          off && "border-border border-dashed bg-transparent",
        )}
      >
        <span className={cn("line-clamp-2 break-words", off && "text-muted-foreground")}>{name(b)}</span>
        {off ? (
          <span className="text-muted-foreground text-xs font-normal">{t("offPhone")}</span>
        ) : (
          !heading && (
            <svg viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden className="fill-chart-1/30 h-7 w-full sm:h-9">
              <path d={ART[isCustomBlock(b) ? (b.content?.kind === "image" ? "tiles" : "lines") : (KIND[b.id] ?? "lines")]} />
            </svg>
          )
        )}
      </div>
    );
  }

  return (
    <div role="group" aria-label={t("title")} className="bg-muted min-w-0 rounded-2xl p-3 sm:p-4">
      {shown.length === 0 ? (
        <p className="text-muted-foreground py-10 text-center text-sm">{t("empty")}</p>
      ) : (
        <div className={cn("flex flex-col gap-2 sm:gap-3", view === "phone" && "mx-auto max-w-60")}>
          {rows.map((row) => (
            <div key={row[0].id} className={view === "large" ? "flex gap-2 sm:gap-3" : "grid"}>
              {row.map(box)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
