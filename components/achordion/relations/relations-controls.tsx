"use client";

import { useId, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ChevronDown, Search } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EDGE_KINDS, type ArtistGraph, type EdgeKind } from "@/lib/artist-graph-types";
import { EDGE_COLORS, EDGE_STYLES, searchNodes } from "@/lib/relations-view";
import { cn } from "@/lib/utils";

/** One setting of the map: its name and its value on the button, every choice explained in the menu. */
function MapSelect({
  name,
  value,
  active = false,
  disabled,
  children,
}: {
  name: string;
  value: string;
  /** It hides part of the map: the button says so. */
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        className={cn(
          "bg-background hover:bg-muted data-popup-open:bg-muted focus-visible:ring-ring flex h-9 min-w-0 items-center gap-1.5 rounded-md border pr-2 pl-3 text-sm outline-none focus-visible:ring-2 disabled:opacity-50 pointer-coarse:h-11",
          active && "border-primary",
        )}
      >
        <span className="text-muted-foreground shrink-0">{name}</span>
        <span className="min-w-0 flex-1 truncate text-left font-medium sm:max-w-44">{value}</span>
        <ChevronDown className="text-muted-foreground size-4 shrink-0" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-80 max-w-[calc(100vw-1.5rem)]">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

const ITEM = "gap-2.5 py-1.5 pointer-coarse:py-2.5";

/** A choice and what it does. */
function Choice({ label, help }: { label: string; help?: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate font-medium">{label}</span>
      {help && <span className="text-muted-foreground block text-xs leading-4">{help}</span>}
    </span>
  );
}

/** A setting with one value at a time (period, colours, theme). */
export function ChoiceSelect<T extends string>({
  name,
  title,
  value,
  options,
  onChange,
  active,
  disabled,
}: {
  name: string;
  /** What the setting does, on top of the menu. */
  title: string;
  value: T;
  options: readonly { value: T; label: string; help?: string; note?: string }[];
  onChange: (value: T) => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <MapSelect name={name} value={options.find((o) => o.value === value)?.label ?? ""} active={active} disabled={disabled}>
      <DropdownMenuGroup>
        <DropdownMenuLabel>{title}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as T)}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value} closeOnClick className={ITEM}>
              <Choice label={o.label} help={o.help} />
              {o.note && <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{o.note}</span>}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
    </MapSelect>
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

/** Which kinds of link are drawn. */
export function LinksSelect({
  shown,
  onChange,
}: {
  shown: ReadonlySet<EdgeKind>;
  onChange: (shown: ReadonlySet<EdgeKind>) => void;
}) {
  const t = useTranslations("Relations.links");
  const all = shown.size === EDGE_KINDS.length;
  const [only] = shown;
  const value = all ? t("all") : shown.size === 1 ? t(only) : t("some", { count: shown.size, total: EDGE_KINDS.length });
  return (
    <MapSelect name={t("name")} value={value} active={!all}>
      <DropdownMenuGroup>
        <DropdownMenuLabel>{t("label")}</DropdownMenuLabel>
        {EDGE_KINDS.map((kind) => (
          <DropdownMenuCheckboxItem
            key={kind}
            checked={shown.has(kind)}
            onCheckedChange={(on) => {
              const next = new Set(shown);
              if (on) next.add(kind);
              else next.delete(kind);
              onChange(next);
            }}
            className={ITEM}
          >
            <LinkChip kind={kind} />
            <Choice label={t(kind)} help={t(`help.${kind}`)} />
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        closeOnClick={false}
        onClick={() => onChange(new Set(all ? [] : EDGE_KINDS))}
        className={cn(ITEM, "font-medium")}
      >
        {t(all ? "hideAll" : "showAll")}
      </DropdownMenuItem>
    </MapSelect>
  );
}

/** The strokes are drawn for the dark map: keep them on a dark chip in both themes. */
function LinkChip({ kind }: { kind: EdgeKind }) {
  return (
    <span className="shrink-0 rounded-sm bg-[#0c0c12] px-1 py-1">
      <LinkSample kind={kind} />
    </span>
  );
}

/** What the strokes on the map mean. Nothing to click: they are chosen in the menu above it. */
export function LinksLegend({ shown }: { shown: ReadonlySet<EdgeKind> }) {
  const t = useTranslations("Relations.links");
  if (shown.size === 0) return null;
  return (
    <ul aria-label={t("legend")} className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      {EDGE_KINDS.filter((kind) => shown.has(kind)).map((kind) => (
        <li key={kind} className="flex items-center gap-1.5">
          <LinkChip kind={kind} />
          {t(kind)}
        </li>
      ))}
    </ul>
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
