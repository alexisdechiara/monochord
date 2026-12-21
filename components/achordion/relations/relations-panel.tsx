"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { X } from "lucide-react";
import { LazyArtistAvatar } from "@/components/achordion/lazy-artist-avatar";
import type { ArtistGraph, EdgeKind } from "@/lib/artist-graph-types";
import { artistHref } from "@/lib/entity-links";
import {
  bridges,
  galaxyColor,
  galaxyMembers,
  galaxyName,
  galaxyRows,
  neighbours,
  yearOf,
} from "@/lib/relations-view";
import { cn } from "@/lib/utils";

type RelationsT = ReturnType<typeof useTranslations<"Relations">>;

/** Artists listed in a card before "and N others". */
const RELATED_SHOWN = 40;
const MEMBERS_SHOWN = 30;

/** A galaxy's name in the visitor's language: its genres, else its most played artist. */
export function galaxyLabel(t: RelationsT, graph: Pick<ArtistGraph, "nodes" | "communities">, c: number): string {
  const name = galaxyName(graph, c);
  if (name.kind === "genre") return name.label;
  if (name.kind === "around") return t("galaxies.around", { name: name.name });
  return name.kind === "unlinked" ? t("unlinked") : t("galaxies.unnamed");
}

const CARD = "border-border/60 min-w-0 rounded-xl border p-4";
const ROW =
  "hover:bg-muted focus-visible:ring-ring flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-2 pointer-coarse:py-2.5";

function Dot({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("ring-foreground/15 size-2.5 shrink-0 rounded-full ring-1", className)}
      style={{ background: color }}
    />
  );
}

function CloseButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="hover:bg-muted focus-visible:ring-ring -mt-1 -mr-1 shrink-0 rounded-md p-1.5 outline-none focus-visible:ring-2 pointer-coarse:p-2.5"
    >
      <X className="size-4" aria-hidden />
    </button>
  );
}

interface PanelProps {
  graph: ArtistGraph;
  /** Listens of the period, per node. */
  counts: readonly number[];
  shown: ReadonlySet<EdgeKind>;
  /** The map's colour of each node, for the dots. */
  colors: readonly string[];
  selected: number | null;
  galaxy: number | null;
  /** Shows an artist on the map (or nothing). */
  onSelect: (index: number | null) => void;
  /** Puts a galaxy forward (or none). */
  onGalaxy: (c: number | null) => void;
  className?: string;
}

/** The chosen artist: what the map knows about them and who they are linked to. */
function ArtistCard({ graph, counts, shown, colors, index, onSelect, onGalaxy }: PanelProps & { index: number }) {
  const t = useTranslations("Relations");
  const node = graph.nodes[index];
  const related = useMemo(() => neighbours(graph, index, shown), [graph, index, shown]);
  const href = artistHref({ mbid: node.id, name: node.name });
  return (
    <section aria-labelledby="relations-artist" className={cn(CARD, "space-y-3")}>
      <div className="flex items-start gap-3">
        <LazyArtistAvatar key={node.id} mbid={node.id} name={node.name} className="size-12" />
        <div className="min-w-0 flex-1">
          <h2 id="relations-artist" className="truncate text-base leading-tight font-semibold">
            <Link href={href} prefetch={false} className="underline-offset-4 hover:underline">
              {node.name}
            </Link>
          </h2>
          <button
            type="button"
            onClick={() => onGalaxy(node.c)}
            className="text-muted-foreground hover:text-foreground mt-1 flex max-w-full items-center gap-1.5 text-xs pointer-coarse:py-1"
          >
            <Dot color={galaxyColor(graph, node.c)} className="size-2" />
            <span className="truncate">{galaxyLabel(t, graph, node.c)}</span>
          </button>
          <p className="mt-1 text-sm">
            {t("listens", { count: counts[index] ?? 0 })}
            {node.first > 0 && (
              <span className="text-muted-foreground"> · {t("firstListen", { year: String(yearOf(node.first)) })}</span>
            )}
          </p>
        </div>
        <CloseButton onClick={() => onSelect(null)} label={t("close")} />
      </div>

      {(node.genres.length > 0 || node.themes.length > 0) && (
        <div className="flex flex-wrap gap-1">
          {node.genres.map((x) => (
            <span key={`g${x}`} className="bg-muted rounded-full px-2 py-0.5 text-xs">
              {x}
            </span>
          ))}
          {node.themes.map((x) => (
            <span key={`t${x}`} className="rounded-full border px-2 py-0.5 text-xs">
              {x}
            </span>
          ))}
        </div>
      )}

      <div>
        <h3 className="mb-1.5 text-xs font-medium">{t("related", { count: related.length })}</h3>
        {related.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("noRelated")}</p>
        ) : (
          <ul className="-mx-2 max-h-72 space-y-0.5 overflow-y-auto">
            {related.slice(0, RELATED_SHOWN).map((r) => (
              <li key={r.index}>
                <button type="button" onClick={() => onSelect(r.index)} className={ROW}>
                  <Dot color={colors[r.index] ?? galaxyColor(graph, graph.nodes[r.index].c)} className="size-2" />
                  <span className="min-w-0 flex-1 truncate">{graph.nodes[r.index].name}</span>
                  <span className="text-muted-foreground max-w-[50%] shrink-0 truncate text-xs">
                    {r.kinds.map((k) => t(`kinds.${k}`)).join(" · ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {related.length > RELATED_SHOWN && (
          <p className="text-muted-foreground mt-1 text-xs">{t("more", { count: related.length - RELATED_SHOWN })}</p>
        )}
      </div>

      <Link
        href={href}
        prefetch={false}
        className="text-primary inline-block text-sm font-medium underline-offset-4 hover:underline pointer-coarse:py-1"
      >
        {t("openArtist")}
      </Link>
    </section>
  );
}

/** The galaxy put forward: its weight and its artists, the same content as the map, as a list. */
function GalaxyCard({ graph, counts, colors, c, onSelect, onGalaxy }: PanelProps & { c: number }) {
  const t = useTranslations("Relations");
  const format = useFormatter();
  const members = useMemo(() => galaxyMembers(graph, counts, c), [graph, counts, c]);
  const row = useMemo(() => galaxyRows(graph, counts).find((r) => r.index === c), [graph, counts, c]);
  return (
    <section aria-labelledby="relations-galaxy" className={cn(CARD, "space-y-3")}>
      <div className="flex items-start gap-2.5">
        <Dot color={galaxyColor(graph, c)} className="mt-1.5" />
        <div className="min-w-0 flex-1">
          <h2 id="relations-galaxy" className="text-base leading-tight font-semibold">
            {galaxyLabel(t, graph, c)}
          </h2>
          <p className="text-muted-foreground mt-1 text-xs">
            {t("artists", { count: members.length })}
            {row && ` · ${t("galaxies.share", { share: format.number(row.share, { style: "percent", maximumFractionDigits: row.share < 0.1 ? 1 : 0 }) })}`}
          </p>
        </div>
        <CloseButton onClick={() => onGalaxy(null)} label={t("close")} />
      </div>
      <div>
        <h3 className="mb-1.5 text-xs font-medium">{t("galaxies.top")}</h3>
        <ol className="-mx-2 max-h-80 space-y-0.5 overflow-y-auto">
          {members.slice(0, MEMBERS_SHOWN).map((i) => (
            <li key={i}>
              <button type="button" onClick={() => onSelect(i)} className={ROW}>
                <Dot color={colors[i] ?? galaxyColor(graph, c)} className="size-2" />
                <span className="min-w-0 flex-1 truncate">{graph.nodes[i].name}</span>
                <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{format.number(counts[i] ?? 0)}</span>
              </button>
            </li>
          ))}
        </ol>
        {members.length > MEMBERS_SHOWN && (
          <p className="text-muted-foreground mt-1 text-xs">{t("more", { count: members.length - MEMBERS_SHOWN })}</p>
        )}
      </div>
    </section>
  );
}

/** Every galaxy with its share of the period's listens. */
function GalaxyList({ graph, counts, galaxy, onGalaxy }: PanelProps) {
  const t = useTranslations("Relations");
  const format = useFormatter();
  const rows = useMemo(() => galaxyRows(graph, counts), [graph, counts]);
  const top = Math.max(0.0001, ...rows.map((r) => r.share));
  return (
    <section aria-labelledby="relations-galaxies" className={CARD}>
      <h2 id="relations-galaxies" className="text-sm font-semibold">
        {t("galaxies.title")}
      </h2>
      <p className="text-muted-foreground mt-0.5 text-xs">{t("galaxies.help")}</p>
      <ul className="-mx-2 mt-2 space-y-0.5">
        {rows.map((r) => (
          <li key={r.index}>
            <button
              type="button"
              aria-pressed={galaxy === r.index}
              onClick={() => onGalaxy(galaxy === r.index ? null : r.index)}
              className={cn(
                "focus-visible:ring-ring block w-full rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 pointer-coarse:py-2.5",
                galaxy === r.index ? "bg-muted" : "hover:bg-muted/60",
              )}
            >
              <span className="flex items-center gap-2 text-sm">
                <Dot color={galaxyColor(graph, r.index)} />
                <span className="min-w-0 flex-1 truncate">{galaxyLabel(t, graph, r.index)}</span>
                <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                  {format.number(r.share, { style: "percent", maximumFractionDigits: r.share < 0.1 ? 1 : 0 })}
                </span>
              </span>
              <span className="mt-1.5 flex items-center gap-2">
                <span className="bg-muted-foreground/15 h-1 min-w-0 flex-1 overflow-hidden rounded-full">
                  <span className="bg-primary block h-full rounded-full" style={{ width: `${Math.max(2, (r.share / top) * 100)}%` }} />
                </span>
                <span className="text-muted-foreground shrink-0 text-[11px] tabular-nums">{t("artists", { count: r.size })}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Artists linked to several galaxies at once. */
function BridgeList({ graph, onSelect }: PanelProps) {
  const t = useTranslations("Relations");
  const format = useFormatter();
  const rows = useMemo(() => bridges(graph, 5), [graph]);
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="relations-bridges" className={CARD}>
      <h2 id="relations-bridges" className="text-sm font-semibold">
        {t("bridges.title")}
      </h2>
      <p className="text-muted-foreground mt-0.5 text-xs">{t("bridges.help")}</p>
      <ul className="-mx-2 mt-2 space-y-0.5">
        {rows.map((b) => (
          <li key={b.index}>
            <button
              type="button"
              onClick={() => onSelect(b.index)}
              className="hover:bg-muted focus-visible:ring-ring block w-full rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 pointer-coarse:py-2.5"
            >
              <span className="block truncate text-sm">{graph.nodes[b.index].name}</span>
              <span className="text-muted-foreground line-clamp-2 text-xs">
                {t("bridges.between", {
                  galaxies: format.list(
                    [graph.nodes[b.index].c, ...b.galaxies].map((c) => galaxyLabel(t, graph, c)),
                    { type: "conjunction" },
                  ),
                })}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Beside the map: the chosen artist or galaxy, then every galaxy and the
 * artists that tie them together. Everything the map shows can be reached
 * from here with a keyboard.
 */
export function RelationsPanel(props: PanelProps) {
  const t = useTranslations("Relations");
  const { graph, selected, galaxy, className } = props;
  return (
    <aside className={cn("min-w-0 space-y-4", className)}>
      {selected !== null && graph.nodes[selected] ? (
        <ArtistCard {...props} index={selected} />
      ) : galaxy !== null && graph.communities[galaxy] ? (
        <GalaxyCard {...props} c={galaxy} />
      ) : null}
      <GalaxyList {...props} />
      <BridgeList {...props} />
      <div className="text-muted-foreground space-y-1 px-1 text-xs">
        <p>{t("summary", { artists: graph.nodes.length, links: graph.edges.length })}</p>
        <p>{t("sources")}</p>
      </div>
    </aside>
  );
}
