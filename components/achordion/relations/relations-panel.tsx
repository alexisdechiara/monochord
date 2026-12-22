"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ArrowLeftRight, Route, X } from "lucide-react";
import { LazyArtistAvatar } from "@/components/achordion/lazy-artist-avatar";
import type { ArtistGraph, EdgeKind } from "@/lib/artist-graph-types";
import { artistHref } from "@/lib/entity-links";
import type { ArtistPath } from "@/lib/relations-path";
import {
  bridges,
  galaxyColor,
  galaxyMembers,
  galaxyLabel,
  galaxyRows,
  neighbours,
  yearOf,
} from "@/lib/relations-view";
import { cn } from "@/lib/utils";
import { ArtistSearch, LinkSample } from "./relations-controls";

/** Artists listed in a card before "and N others". */
const RELATED_SHOWN = 40;
const MEMBERS_SHOWN = 30;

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
  /** Lists the artists that tie galaxies together: only when there is no map to show them over. */
  withBridges: boolean;
  /** Shows an artist on the map (or nothing). */
  onSelect: (index: number | null) => void;
  /** Puts a galaxy forward (or none). */
  onGalaxy: (c: number | null) => void;
  /** The other end of the way being shown, and that way (null when there is none). */
  target: number | null;
  path: ArtistPath | null;
  /** The visitor is choosing the other end: the next artist picked, here or on the map, is it. */
  picking: boolean;
  onPicking: (picking: boolean) => void;
  onTarget: (index: number) => void;
  onSwap: () => void;
  /** Rings an artist on the map (the search's current row). */
  onRing: (index: number | null) => void;
  /** Shows an artist of the way on the map without leaving it. */
  onPoint: (index: number) => void;
  /** Shows every kind of link again; null when they all are. */
  onAllLinks: (() => void) | null;
  className?: string;
}

/** The chosen artist: what the map knows about them and who they are linked to. */
function ArtistCard({
  graph,
  counts,
  shown,
  colors,
  index,
  onSelect,
  onGalaxy,
  picking,
  onPicking,
  onTarget,
  onRing,
}: PanelProps & { index: number }) {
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

      {picking ? (
        <div className="bg-muted/50 space-y-2 rounded-lg p-3">
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1 text-xs">{t("path.pick", { name: node.name })}</p>
            <CloseButton onClick={() => onPicking(false)} label={t("path.cancel")} />
          </div>
          <ArtistSearch graph={graph} onPick={onTarget} onActive={onRing} label={t("path.search")} autoFocus />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onPicking(true)}
          className="hover:bg-muted focus-visible:ring-ring inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 pointer-coarse:py-2.5"
        >
          <Route className="size-4" aria-hidden />
          {t("path.find")}
        </button>
      )}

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

/** The way between two artists: each one on it, and what ties them to the next. */
function PathCard({
  graph,
  colors,
  index,
  target,
  path,
  onSelect,
  onSwap,
  onPoint,
  onAllLinks,
}: PanelProps & { index: number; target: number }) {
  const t = useTranslations("Relations");
  const format = useFormatter();
  const between = path ? path.nodes.length - 2 : 0;
  const artist = (i: number) => (
    <button
      type="button"
      onClick={() => onPoint(i)}
      className={cn(ROW, "font-medium")}
      aria-label={t("path.show", { name: graph.nodes[i].name })}
    >
      <Dot color={colors[i] ?? galaxyColor(graph, graph.nodes[i].c)} />
      <span className="min-w-0 flex-1 truncate">{graph.nodes[i].name}</span>
    </button>
  );
  return (
    <section aria-labelledby="relations-path" className={cn(CARD, "space-y-3")}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 id="relations-path" className="text-base leading-tight font-semibold">
            {t("path.title", { from: graph.nodes[index].name, to: graph.nodes[target].name })}
          </h2>
          {path && <p className="text-muted-foreground mt-1 text-xs">{t("path.between", { count: between })}</p>}
        </div>
        <CloseButton onClick={() => onSelect(null)} label={t("close")} />
      </div>
      {path ? (
        <ol className="-mx-2">
          {path.nodes.map((i, at) => (
            <li key={i}>
              {artist(i)}
              {path.steps[at] && (
                <div className="border-border/70 text-muted-foreground ml-[13px] space-y-1 border-l py-1.5 pl-4 text-xs">
                  {path.steps[at].kinds.map((kind) => (
                    <p key={kind} className="flex items-start gap-2">
                      <span className="mt-px shrink-0 rounded-sm bg-[#0c0c12] px-1 py-1">
                        <LinkSample kind={kind} />
                      </span>
                      <span className="min-w-0">
                        {t(`path.kinds.${kind}`)}
                        {kind === "genre" &&
                          path.steps[at].genres.length > 0 &&
                          t("path.genres", { genres: format.list(path.steps[at].genres, { type: "conjunction" }) })}
                      </span>
                    </p>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-muted-foreground text-sm">{t(onAllLinks ? "path.noneShown" : "path.none")}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onSwap}
          className="hover:bg-muted focus-visible:ring-ring inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium outline-none focus-visible:ring-2 pointer-coarse:py-2.5"
        >
          <ArrowLeftRight className="size-3.5" aria-hidden />
          {t("path.swap")}
        </button>
        {!path && onAllLinks && (
          <button
            type="button"
            onClick={onAllLinks}
            className="hover:bg-muted focus-visible:ring-ring rounded-md border px-3 py-1.5 text-xs font-medium outline-none focus-visible:ring-2 pointer-coarse:py-2.5"
          >
            {t("path.allLinks")}
          </button>
        )}
      </div>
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
                <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{t("artists", { count: r.size })}</span>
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
 * Beside the map: the chosen artist or galaxy, then every galaxy.
 * Everything the map shows can be reached from here with a keyboard.
 */
export function RelationsPanel(props: PanelProps) {
  const t = useTranslations("Relations");
  const { graph, selected, galaxy, target, className } = props;
  return (
    <aside className={cn("min-w-0 space-y-4", className)}>
      {selected !== null && target !== null && graph.nodes[selected] && graph.nodes[target] ? (
        <PathCard {...props} index={selected} target={target} />
      ) : selected !== null && graph.nodes[selected] ? (
        <ArtistCard {...props} index={selected} />
      ) : galaxy !== null && graph.communities[galaxy] ? (
        <GalaxyCard {...props} c={galaxy} />
      ) : null}
      <GalaxyList {...props} />
      {props.withBridges && <BridgeList {...props} />}
      <div className="text-muted-foreground space-y-1 px-1 text-xs">
        <p>{t("summary", { artists: graph.nodes.length, links: graph.edges.length })}</p>
        <p>{t("sources")}</p>
      </div>
    </aside>
  );
}
