"use client";

import { useId, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Search } from "lucide-react";
import { EDGE_KINDS, type ArtistGraph, type EdgeKind } from "@/lib/artist-graph-types";
import { EDGE_COLORS, EDGE_STYLES, searchNodes } from "@/lib/relations-view";
import { cn } from "@/lib/utils";

/** A row of mutually exclusive choices (period, colours). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  /** Null when none applies for now. */
  value: T | null;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="border-border/60 bg-muted/40 inline-flex max-w-full overflow-x-auto rounded-lg border p-1"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "shrink-0 rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors max-sm:flex-1 pointer-coarse:py-2.5",
            value === o.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A short stroke drawn like the links of a kind: its colour and its dashes. */
export function LinkSample({ kind, className }: { kind: EdgeKind; className?: string }) {
  const dash = EDGE_STYLES[kind] === 1 ? "5 3" : EDGE_STYLES[kind] === 2 ? "1.5 3.5" : undefined;
  return (
    <svg viewBox="0 0 22 8" aria-hidden className={cn("h-2 w-[22px] shrink-0", className)}>
      <line
        x1="1"
        y1="4"
        x2="21"
        y2="4"
        stroke={EDGE_COLORS[kind]}
        strokeWidth={kind === "genre" ? 1.5 : 2.5}
        strokeLinecap="round"
        strokeDasharray={dash}
        opacity={kind === "genre" ? 0.7 : 1}
      />
    </svg>
  );
}

/** Which kinds of link are drawn; doubles as the legend of their strokes. */
export function KindToggles({
  shown,
  onToggle,
}: {
  shown: ReadonlySet<EdgeKind>;
  onToggle: (kind: EdgeKind) => void;
}) {
  const t = useTranslations("Relations");
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("links.label")}>
      {EDGE_KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          aria-pressed={shown.has(kind)}
          onClick={() => onToggle(kind)}
          className={cn(
            "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs transition-opacity pointer-coarse:py-2.5",
            shown.has(kind) ? "opacity-100" : "opacity-45",
          )}
        >
          {/* The strokes are drawn for the dark map: keep them on a dark chip in both themes. */}
          <span className="rounded-sm bg-[#0c0c12] px-1 py-1">
            <LinkSample kind={kind} />
          </span>
          {t(`links.${kind}`)}
        </button>
      ))}
    </div>
  );
}

/** Finds an artist on the map: arrows move through the matches, Enter goes to one. */
export function ArtistSearch({
  graph,
  onPick,
  onActive,
  label,
  autoFocus = false,
  className,
}: {
  graph: ArtistGraph;
  onPick: (index: number) => void;
  /** The match the arrows are on (or the first one), to point at it on the map. */
  onActive: (index: number | null) => void;
  /** What is searched for, when it isn't just "an artist". */
  label?: string;
  autoFocus?: boolean;
  className?: string;
}) {
  const t = useTranslations("Relations");
  const name = label ?? t("search");
  const format = useFormatter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const results = searchNodes(graph, query, 7);
  const showList = open && query.trim().length > 0;

  const change = (value: string) => {
    setQuery(value);
    setActive(0);
    setOpen(true);
    onActive(searchNodes(graph, value, 1)[0] ?? null);
  };
  const move = (to: number) => {
    setActive(to);
    onActive(results[to] ?? null);
  };
  const pick = (index: number) => {
    onPick(index);
    setQuery("");
    setOpen(false);
    onActive(null);
  };

  return (
    <div className={cn("relative min-w-0", className)}>
      <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" aria-hidden />
      <input
        type="search"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && results[active] !== undefined ? `${listId}-${active}` : undefined}
        value={query}
        onChange={(e) => change(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          onActive(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && results.length) {
            e.preventDefault();
            move((active + 1) % results.length);
          } else if (e.key === "ArrowUp" && results.length) {
            e.preventDefault();
            move((active - 1 + results.length) % results.length);
          } else if (e.key === "Enter" && results[active] !== undefined) {
            e.preventDefault();
            pick(results[active]);
          } else if (e.key === "Escape" && query) {
            e.stopPropagation();
            change("");
          }
        }}
        placeholder={name}
        aria-label={name}
        autoFocus={autoFocus}
        className="border-input bg-background focus-visible:ring-ring h-9 w-full rounded-md border pr-2 pl-8 text-sm outline-none focus-visible:ring-2 pointer-coarse:h-11"
      />
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={name}
          className="bg-popover absolute right-0 left-0 z-50 mt-1 overflow-hidden rounded-md border shadow-md"
        >
          {results.length === 0 ? (
            <li className="text-muted-foreground px-3 py-2 text-sm">{t("searchEmpty")}</li>
          ) : (
            results.map((i, at) => (
              <li
                key={i}
                id={`${listId}-${at}`}
                role="option"
                aria-selected={at === active}
                // Before the input's blur, which closes the list.
                onPointerDown={(e) => {
                  e.preventDefault();
                  pick(i);
                }}
                onPointerEnter={() => move(at)}
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm pointer-coarse:py-3",
                  at === active && "bg-muted",
                )}
              >
                <span className="truncate">{graph.nodes[i].name}</span>
                <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                  {format.number(graph.nodes[i].listens)}
                </span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
