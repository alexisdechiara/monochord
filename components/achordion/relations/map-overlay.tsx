"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ChevronDown, Waypoints } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ArtistGraph } from "@/lib/artist-graph-types";
import { COMPACT_WIDTH, bridges, galaxyColor, galaxyLabel } from "@/lib/relations-view";
import { cn } from "@/lib/utils";
import { PANEL_BESIDE_WIDTH, type RelationsEngine } from "./engine";

/** A button over the map. */
export function MapButton({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
          className="flex size-9 items-center justify-center rounded-md bg-[#1c1c27] text-white/90 ring-1 ring-white/10 transition-colors outline-none hover:bg-[#2a2a38] focus-visible:ring-2 focus-visible:ring-white/70 pointer-coarse:size-11"
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="left">{label}</TooltipContent>
    </Tooltip>
  );
}

/** A gesture hint stays this long. */
const HINT_MS = 2_200;
export type GestureHint = "wheel" | "touch";

/** The gesture the visitor just tried and that is left to the page, for a moment. */
export function useGestureHint(): [GestureHint | null, (kind: GestureHint) => void] {
  const [hint, setHint] = useState<GestureHint | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [
    hint,
    (kind) => {
      setHint(kind);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setHint(null), HINT_MS);
    },
  ];
}

/** The key that zooms with the wheel, as this computer names it. */
export const zoomKey = (): string =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl";

export function MapHint({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p
      className={cn(
        "animate-in fade-in rounded-full bg-white px-3.5 py-1.5 text-center text-xs font-medium text-[#0c0c12] shadow-lg duration-150",
        className,
      )}
    >
      {children}
    </p>
  );
}

/** The hover card the engine fills and moves. */
export function HoverCard({ ref }: { ref: React.Ref<HTMLDivElement> }) {
  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute top-0 left-0 z-10 max-w-60 rounded-md bg-white px-2.5 py-1.5 text-[#0c0c12] shadow-lg"
      style={{ visibility: "hidden" }}
    >
      <p data-title className="truncate text-xs font-semibold" />
      <p data-detail className="truncate text-xs opacity-70" />
    </div>
  );
}

/**
 * Artists linked to several galaxies at once, over the map's corner. Folds
 * to its title; starts folded on a narrow map, where it would hide it.
 */
export function BridgesOverlay({
  graph,
  engine,
  selected,
  onSelect,
}: {
  graph: ArtistGraph;
  engine: RelationsEngine;
  selected: number | null;
  onSelect: (index: number) => void;
}) {
  const t = useTranslations("Relations.bridges");
  const tr = useTranslations("Relations");
  const format = useFormatter();
  const rows = useMemo(() => bridges(graph, 5), [graph]);
  const box = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(() => engine.size().width >= PANEL_BESIDE_WIDTH);

  // Galaxy names keep clear of the panel.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const report = () => engine.reserve({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
    const observer = new ResizeObserver(report);
    observer.observe(el);
    return () => {
      observer.disconnect();
      engine.reserve(null);
    };
  }, [engine]);

  if (rows.length === 0) return null;
  return (
    <section
      ref={box}
      aria-label={t("title")}
      className={cn(
        "absolute top-2 left-2 z-[5] flex max-h-[calc(100%-4rem)] flex-col overflow-hidden rounded-lg bg-[#1c1c27]/95 text-white ring-1 ring-white/10 @max-[560px]:top-[60px] @max-[560px]:max-h-[calc(100%-4.75rem)]",
        open && "w-64 max-w-[calc(100%-1rem)]",
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((cur) => !cur)}
        className="flex h-9 w-full shrink-0 items-center gap-2 px-3 text-left text-sm font-medium outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-inset pointer-coarse:h-11"
      >
        <Waypoints className="size-4 shrink-0 text-white/70" aria-hidden />
        <span className="flex-1">{t("title")}</span>
        <ChevronDown className={cn("size-4 shrink-0 text-white/70 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="min-h-0 overflow-y-auto overscroll-contain px-1 pb-1">
          <p className="px-2 pb-1.5 text-xs leading-4 text-white/65">{t("help")}</p>
          <ul>
            {rows.map((b) => {
              const galaxies = [graph.nodes[b.index].c, ...b.galaxies];
              return (
                <li key={b.index}>
                  <button
                    type="button"
                    aria-pressed={selected === b.index}
                    onClick={() => {
                      onSelect(b.index);
                      // On a narrow map the list would cover the artist it just showed.
                      if (engine.size().width < COMPACT_WIDTH) setOpen(false);
                    }}
                    className={cn(
                      "block w-full rounded-md px-2 py-1.5 text-left outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/70 pointer-coarse:py-2",
                      selected === b.index && "bg-white/10",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm">{graph.nodes[b.index].name}</span>
                      <span className="flex shrink-0 gap-1" aria-hidden>
                        {galaxies.map((c) => (
                          <span key={c} className="size-2 rounded-full" style={{ background: galaxyColor(graph, c) }} />
                        ))}
                      </span>
                    </span>
                    <span className="block truncate text-xs text-white/65">
                      {t("between", { galaxies: format.list(galaxies.map((c) => galaxyLabel(tr, graph, c)), { type: "conjunction" }) })}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
