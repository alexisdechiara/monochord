"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Loader2, Search, X } from "lucide-react";
import type { Graph as CosmosGraph } from "@cosmos.gl/graph";
import { EDGE_KINDS, type ArtistGraph, type EdgeKind } from "@/lib/artist-graph-core";
import { artistColor } from "@/lib/artist-color";
import { artistHref } from "@/lib/entity-links";
import {
  EDGE_COLORS,
  RELATION_PERIODS,
  galaxyColor,
  hexToRgba,
  initialPositions,
  isUnlinked,
  linkArrays,
  linksOf,
  neighbours,
  periodCounts,
  pointSizes,
  searchNodes,
  type RelationPeriod,
} from "@/lib/relations-view";
import { cn } from "@/lib/utils";

type Status = "empty" | "building" | "ready";
interface Payload {
  status: Status;
  progress: { done: number; total: number } | null;
  graph: ArtistGraph | null;
  periods: Record<"30d" | "1y", number[]> | null;
}
type ColorMode = "galaxy" | "artist";

/** Names drawn over the canvas: the most listened artists of the period. */
const LABELS = 24;
/** Galaxy names drawn over the canvas. */
const GALAXY_LABELS = 8;
const BACKGROUND = "#0c0c12";
const POLL_BUILDING_MS = 30_000;

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="border-border/60 bg-muted/40 inline-flex rounded-lg border p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-md px-3 py-1 text-xs font-medium transition-colors pointer-coarse:py-2",
            value === o.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function RelationsGraph() {
  const t = useTranslations("Relations");
  const format = useFormatter();
  const [data, setData] = useState<Payload | null>(null);
  const [failed, setFailed] = useState(false);
  const [webgl, setWebgl] = useState<boolean | null>(null);
  const [period, setPeriod] = useState<RelationPeriod>("all");
  const [colorMode, setColorMode] = useState<ColorMode>("galaxy");
  const [shown, setShown] = useState<ReadonlySet<EdgeKind>>(() => new Set(EDGE_KINDS));
  const [theme, setTheme] = useState<string | null>(null);
  const [galaxy, setGalaxy] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [settled, setSettled] = useState(false);

  const box = useRef<HTMLDivElement>(null);
  const cosmos = useRef<CosmosGraph | null>(null);
  const labelLayer = useRef<HTMLDivElement>(null);
  const hovered = useRef<{ i: number; at: [number, number] } | null>(null);
  /** Labels need moving: set by the layout, zoom and drag callbacks. */
  const dirty = useRef(true);
  /** The visitor zoomed or picked something: stop reframing for them. */
  const moved = useRef(false);
  /** The first render after creation starts the layout; later ones only restyle. */
  const fresh = useRef(false);

  const graph = data?.graph ?? null;

  // ── Data ────────────────────────────────────────────────────────────
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const res = await fetch("/api/relations/graph");
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as Payload;
        if (stop) return;
        setData(body);
        setFailed(false);
        if (body.status === "building") timer = setTimeout(load, POLL_BUILDING_MS);
      } catch {
        if (!stop) setFailed(true);
      }
    };
    void load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, []);

  const counts = useMemo(() => (graph ? periodCounts(graph, data?.periods ?? null, period) : []), [graph, data, period]);
  const labelled = useMemo(
    () =>
      counts
        .map((n, i) => [i, n] as const)
        .filter(([, n]) => n > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, LABELS)
        .map(([i]) => i),
    [counts],
  );
  const galaxies = useMemo(
    () =>
      graph
        ? graph.communities
            .map((c, i) => ({ ...c, index: i }))
            .filter((c) => !isUnlinked(graph, c.index) && c.size >= 2)
        : [],
    [graph],
  );
  /** A few big artists per named galaxy: their centre places the galaxy's name. */
  const galaxyAnchors = useMemo(() => {
    if (!graph) return [];
    const wanted = new Set(galaxies.slice(0, GALAXY_LABELS).map((c) => c.index));
    const per = new Map<number, number>();
    const out: number[] = [];
    graph.nodes
      .map((n, i) => [i, n] as const)
      .sort((a, b) => b[1].listens - a[1].listens)
      .forEach(([i, n]) => {
        if (!wanted.has(n.c) || (per.get(n.c) ?? 0) >= 5) return;
        per.set(n.c, (per.get(n.c) ?? 0) + 1);
        out.push(i);
      });
    return out;
  }, [graph, galaxies]);
  const themeMembers = useMemo(
    () => (graph && theme ? graph.nodes.flatMap((n, i) => (n.themes.includes(theme) ? [i] : [])) : null),
    [graph, theme],
  );

  // ── Graph creation (once per graph) ────────────────────────────────
  const graphKey = graph ? `${graph.builtAt}:${graph.nodes.length}` : null;
  useEffect(() => {
    if (!graph || !box.current || webgl === false) return;
    let cancelled = false;
    let instance: CosmosGraph | null = null;
    // With reduced motion, the layout settles out of sight (6 s at most).
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    const fitTimers: ReturnType<typeof setTimeout>[] = [];

    void (async () => {
      let supported = false;
      try {
        supported = !!document.createElement("canvas").getContext("webgl2");
      } catch {
        /* no WebGL */
      }
      if (!supported) {
        setWebgl(false);
        return;
      }
      const { Graph } = await import("@cosmos.gl/graph");
      if (cancelled || !box.current) return;
      if (reduce) settleTimer = setTimeout(() => setSettled(true), 6000);
      instance = new Graph(box.current, {
        backgroundColor: BACKGROUND,
        spaceSize: 4096,
        pointDefaultSize: 4,
        pointGreyoutOpacity: 0.12,
        linkGreyoutOpacity: 0.04,
        renderHoveredPointRing: true,
        hoveredPointRingColor: "#ffffff",
        focusedPointRingColor: "#ffffff",
        scalePointsOnZoom: false,
        curvedLinks: true,
        linkDefaultWidth: 1,
        simulationGravity: 0.05,
        simulationRepulsion: 1.6,
        simulationLinkSpring: 0.4,
        simulationLinkDistance: 12,
        simulationFriction: 0.85,
        simulationCluster: 0.15,
        simulationDecay: 5000,
        fitViewOnInit: true,
        fitViewDelay: 1500,
        fitViewPadding: 0.15,
        rescalePositions: false,
        attribution: "",
        onSimulationEnd: () => {
          dirty.current = true;
          setSettled(true);
          // Frame the settled layout, unless the visitor already moved around.
          if (!moved.current) instance?.fitView(800, 0.1);
        },
        onSimulationTick: () => {
          dirty.current = true;
        },
        onZoom: (_e, userDriven) => {
          dirty.current = true;
          if (userDriven) moved.current = true;
        },
        onDrag: () => {
          dirty.current = true;
        },
        onPointClick: (i) => setSelected(i),
        onBackgroundClick: () => setSelected(null),
        onPointMouseOver: (i, at) => {
          hovered.current = { i, at };
          dirty.current = true;
        },
        onPointMouseOut: () => {
          hovered.current = null;
          dirty.current = true;
        },
      });
      await instance.ready;
      if (cancelled) {
        instance.destroy();
        return;
      }
      instance.setPointPositions(initialPositions(graph));
      instance.setPointClusters(graph.nodes.map((n) => (isUnlinked(graph, n.c) ? undefined : n.c)));
      cosmos.current = instance;
      fresh.current = true;
      setWebgl(true);
      if (!reduce) setSettled(true);
      // Reframe while the layout spreads out, until the visitor takes over.
      for (const ms of [2500, 6000]) {
        fitTimers.push(
          setTimeout(() => {
            if (!moved.current) instance?.fitView(800, 0.1);
          }, ms),
        );
      }
      // Colours, sizes and links come from the effect below.
      setData((d) => (d ? { ...d } : d));
    })().catch(() => {
      if (!cancelled) setWebgl(false);
    });

    return () => {
      cancelled = true;
      clearTimeout(settleTimer);
      fitTimers.forEach(clearTimeout);
      cosmos.current = null;
      instance?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one graph instance per built graph
  }, [graphKey, webgl]);

  // ── Colours, sizes, links ──────────────────────────────────────────
  useEffect(() => {
    const g = cosmos.current;
    if (!g || !graph) return;
    const colors = new Float32Array(graph.nodes.length * 4);
    graph.nodes.forEach((n, i) => {
      const hex =
        colorMode === "artist" && !isUnlinked(graph, n.c)
          ? artistColor({ mbid: n.id, name: n.name }).bg
          : galaxyColor(graph, n.c);
      colors.set(hexToRgba(hex, counts[i] > 0 ? 1 : 0.35), i * 4);
    });
    g.setPointColors(colors);
    g.setPointSizes(pointSizes(counts));
    const { links, colors: linkColors, widths } = linkArrays(graph, shown);
    g.setLinks(links);
    g.setLinkColors(linkColors);
    g.setLinkWidths(widths);
    if (fresh.current) {
      fresh.current = false;
      g.render(1, 0);
    } else g.render();
    g.trackPointPositionsByIndices([...new Set([...labelled, ...galaxyAnchors, ...(selected !== null ? [selected] : [])])]);
    dirty.current = true;
  }, [data, graph, counts, colorMode, shown, labelled, galaxyAnchors, selected]);

  // ── Highlight: selection, then galaxy, then theme ───────────────────
  const related = useMemo(
    () => (graph && selected !== null ? neighbours(graph, selected, shown) : []),
    [graph, selected, shown],
  );
  useEffect(() => {
    const g = cosmos.current;
    if (!g || !graph) return;
    if (selected !== null) {
      g.setConfigPartial({
        focusedPointIndex: selected,
        highlightedPointIndices: [selected, ...related.map((r) => r.index)],
        highlightedLinkIndices: linksOf(graph, selected, shown),
      });
    } else if (galaxy !== null || themeMembers) {
      const members = graph.nodes.flatMap((n, i) =>
        (galaxy === null || n.c === galaxy) && (!themeMembers || n.themes.includes(theme!)) ? [i] : [],
      );
      g.setConfigPartial({
        focusedPointIndex: undefined,
        highlightedPointIndices: members.length ? members : [-1],
        highlightedLinkIndices: [],
      });
    } else {
      g.setConfigPartial({ focusedPointIndex: undefined, highlightedPointIndices: undefined, highlightedLinkIndices: undefined });
    }
  }, [graph, selected, related, galaxy, themeMembers, theme, shown, data]);

  // ── Labels over the canvas, moved every frame without React ─────────
  useEffect(() => {
    if (!graph) return;
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const g = cosmos.current;
      const layer = labelLayer.current;
      if (!g || !layer || !dirty.current) return;
      dirty.current = false;
      const tracked = g.getTrackedPointPositionsMap();
      const width = layer.clientWidth;
      const height = layer.clientHeight;
      const place = (el: Element, space: [number, number] | undefined) => {
        const node = el as HTMLElement;
        if (!space) {
          node.style.display = "none";
          return;
        }
        const [x, y] = g.spaceToScreenPosition(space);
        const inside = x > -50 && y > -20 && x < width + 50 && y < height + 20;
        node.style.display = inside ? "" : "none";
        node.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      };
      for (const el of layer.querySelectorAll("[data-node]")) place(el, tracked.get(Number(el.getAttribute("data-node"))));
      for (const el of layer.querySelectorAll("[data-galaxy]")) {
        const c = Number(el.getAttribute("data-galaxy"));
        let sx = 0, sy = 0, n = 0;
        for (const i of galaxyAnchors) {
          const p = tracked.get(i);
          if (!p || graph.nodes[i]?.c !== c) continue;
          sx += p[0];
          sy += p[1];
          n++;
        }
        place(el, n ? [sx / n, sy / n] : undefined);
      }
      const hover = layer.querySelector<HTMLElement>("[data-hover]");
      if (hover) {
        const h = hovered.current;
        if (!h || !graph.nodes[h.i]) hover.style.display = "none";
        else {
          hover.textContent = graph.nodes[h.i].name;
          place(hover, h.at);
        }
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [graph, galaxyAnchors]);

  // ── Actions ─────────────────────────────────────────────────────────
  const focusNode = useCallback((i: number) => {
    setSelected(i);
    setGalaxy(null);
    moved.current = true;
    cosmos.current?.zoomToPointByIndex(i, 700, 3, true);
  }, []);
  const toggleKind = (kind: EdgeKind) =>
    setShown((cur) => {
      const next = new Set(cur);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  const pickGalaxy = (c: number) => {
    setSelected(null);
    setGalaxy((cur) => (cur === c ? null : c));
    if (graph) cosmos.current?.fitViewByPointIndices(graph.nodes.flatMap((n, i) => (n.c === c ? [i] : [])), 700, 0.2);
  };
  const results = useMemo(() => (graph ? searchNodes(graph, query, 6) : []), [graph, query]);

  // ── Render ──────────────────────────────────────────────────────────
  if (failed && !data) return <p className="text-muted-foreground py-12 text-center text-sm">{t("error")}</p>;
  if (!data) {
    return (
      <div className="flex h-[60vh] min-h-[360px] items-center justify-center rounded-xl" style={{ background: BACKGROUND }}>
        <Loader2 className="size-6 animate-spin text-white/60" aria-label={t("loading")} />
      </div>
    );
  }
  if (!graph || graph.nodes.length === 0) {
    return (
      <div className="border-border/60 rounded-xl border p-8 text-center">
        <p className="font-medium">{t(data.status === "building" ? "building.title" : "empty.title")}</p>
        <p className="text-muted-foreground mx-auto mt-2 max-w-prose text-sm">
          {data.status === "building" && data.progress
            ? t("building.progress", { done: data.progress.done, total: data.progress.total })
            : t("empty.body")}
        </p>
      </div>
    );
  }

  const sel = selected !== null ? graph.nodes[selected] : null;
  const selCount = selected !== null ? counts[selected] : 0;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-3">
        {/* Controls */}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <Segmented
            label={t("period.label")}
            value={period}
            onChange={setPeriod}
            options={RELATION_PERIODS.map((p) => ({ value: p, label: t(`period.${p}`) }))}
          />
          <Segmented
            label={t("color.label")}
            value={colorMode}
            onChange={setColorMode}
            options={[
              { value: "galaxy", label: t("color.galaxy") },
              { value: "artist", label: t("color.artist") },
            ]}
          />
          <div className="relative min-w-0 sm:ml-auto sm:w-56">
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && results[0] !== undefined) {
                  focusNode(results[0]);
                  setQuery("");
                }
              }}
              placeholder={t("search")}
              aria-label={t("search")}
              className="border-input bg-background focus-visible:ring-ring h-9 w-full rounded-md border pr-2 pl-8 text-sm outline-none focus-visible:ring-2 pointer-coarse:h-11"
            />
            {query && results.length > 0 && (
              <ul className="bg-popover absolute right-0 left-0 z-50 mt-1 overflow-hidden rounded-md border shadow-md">
                {results.map((i) => (
                  <li key={i}>
                    <button
                      type="button"
                      onClick={() => {
                        focusNode(i);
                        setQuery("");
                      }}
                      className="hover:bg-muted flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm"
                    >
                      <span className="truncate">{graph.nodes[i].name}</span>
                      <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                        {format.number(graph.nodes[i].listens)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("links.label")}>
          {EDGE_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={shown.has(kind)}
              onClick={() => toggleKind(kind)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-opacity pointer-coarse:py-2",
                shown.has(kind) ? "opacity-100" : "opacity-45",
              )}
            >
              <span className="size-2 rounded-full" style={{ background: EDGE_COLORS[kind] }} aria-hidden />
              {t(`links.${kind}`)}
            </button>
          ))}
        </div>

        {/* Canvas */}
        <div
          className="relative h-[62vh] min-h-[380px] overflow-hidden rounded-xl"
          style={{ background: BACKGROUND }}
        >
          {webgl === false ? (
            <p className="flex h-full items-center justify-center p-6 text-center text-sm text-white/70">{t("noWebgl")}</p>
          ) : (
            <>
              <div
                ref={box}
                className={cn("absolute inset-0 transition-opacity duration-500", settled ? "opacity-100" : "opacity-0")}
                aria-label={t("canvasLabel", { count: graph.nodes.length })}
                role="img"
              />
              <div ref={labelLayer} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
                {galaxies.slice(0, GALAXY_LABELS).map((c) =>
                  c.label ? (
                    <span
                      key={`g${c.index}`}
                      data-galaxy={c.index}
                      className="absolute top-0 left-0 -translate-x-1/2 -translate-y-1/2 text-[11px] font-semibold tracking-wide whitespace-nowrap uppercase opacity-70"
                      style={{ color: galaxyColor(graph, c.index), display: "none", marginTop: -30 }}
                    >
                      {c.label}
                    </span>
                  ) : null,
                )}
                {labelled.map((i) => (
                  <span
                    key={`n${i}`}
                    data-node={i}
                    className="absolute top-0 left-0 max-w-[14ch] truncate pl-3 text-[11px] whitespace-nowrap text-white/85"
                    style={{ display: "none", textShadow: "0 1px 2px #000" }}
                  >
                    {graph.nodes[i].name}
                  </span>
                ))}
                {selected !== null && !labelled.includes(selected) && (
                  <span
                    data-node={selected}
                    className="absolute top-0 left-0 pl-3 text-xs font-semibold whitespace-nowrap text-white"
                    style={{ display: "none", textShadow: "0 1px 2px #000" }}
                  >
                    {graph.nodes[selected].name}
                  </span>
                )}
                <span
                  data-hover
                  className="absolute top-0 left-0 rounded bg-black/70 px-1.5 py-0.5 text-xs whitespace-nowrap text-white"
                  style={{ display: "none", marginLeft: 10, marginTop: -24 }}
                />
              </div>
              {!settled && (
                <p className="absolute inset-0 flex items-center justify-center text-sm text-white/60">{t("settling")}</p>
              )}
              {data.status === "building" && data.progress && (
                <p className="absolute bottom-2 left-3 text-[11px] text-white/60">
                  {t("building.progress", { done: data.progress.done, total: data.progress.total })}
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelected(null);
                  setGalaxy(null);
                  cosmos.current?.fitView(600, 0.15);
                }}
                className="absolute right-2 bottom-2 rounded-md bg-white/10 px-2.5 py-1 text-xs text-white/80 hover:bg-white/20 pointer-coarse:px-3 pointer-coarse:py-2"
              >
                {t("reset")}
              </button>
            </>
          )}
        </div>

        {graph.themes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("themes.label")}>
            <span className="text-muted-foreground mr-1 text-xs">{t("themes.label")}</span>
            {graph.themes.slice(0, 16).map(([name, n]) => (
              <button
                key={name}
                type="button"
                aria-pressed={theme === name}
                onClick={() => {
                  setSelected(null);
                  setTheme((cur) => (cur === name ? null : name));
                }}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-xs pointer-coarse:py-1.5",
                  theme === name ? "bg-primary text-primary-foreground border-transparent" : "hover:bg-muted",
                )}
              >
                {name} <span className="opacity-60 tabular-nums">{n}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Side panel */}
      <aside className="border-border/60 min-w-0 space-y-4 rounded-xl border p-4">
        {sel ? (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-muted-foreground text-xs">{graph.communities[sel.c]?.label || t("unlinked")}</p>
                <Link href={artistHref({ mbid: sel.id, name: sel.name })} prefetch={false} className="block truncate text-lg font-semibold hover:underline">
                  {sel.name}
                </Link>
                <p className="text-muted-foreground text-sm">{t("listens", { count: selCount })}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label={t("close")}
                className="hover:bg-muted rounded-md p-1 pointer-coarse:p-2"
              >
                <X className="size-4" />
              </button>
            </div>
            {(sel.genres.length > 0 || sel.themes.length > 0) && (
              <div className="flex flex-wrap gap-1">
                {sel.genres.map((x) => (
                  <span key={`g${x}`} className="bg-muted rounded-full px-2 py-0.5 text-xs">{x}</span>
                ))}
                {sel.themes.map((x) => (
                  <span key={`t${x}`} className="rounded-full border px-2 py-0.5 text-xs">{x}</span>
                ))}
              </div>
            )}
            <div>
              <p className="mb-1.5 text-xs font-medium">{t("related", { count: related.length })}</p>
              {related.length === 0 ? (
                <p className="text-muted-foreground text-sm">{t("noRelated")}</p>
              ) : (
                <ul className="max-h-[40vh] space-y-0.5 overflow-y-auto">
                  {related.slice(0, 40).map((r) => (
                    <li key={r.index}>
                      <button
                        type="button"
                        onClick={() => focusNode(r.index)}
                        className="hover:bg-muted flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm"
                      >
                        <span className="min-w-0 flex-1 truncate">{graph.nodes[r.index].name}</span>
                        <span className="flex shrink-0 gap-1">
                          {r.kinds.map((k) => (
                            <span
                              key={k}
                              title={t(`links.${k}`)}
                              aria-label={t(`links.${k}`)}
                              className="size-2 rounded-full"
                              style={{ background: EDGE_COLORS[k] }}
                            />
                          ))}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Link
              href={artistHref({ mbid: sel.id, name: sel.name })}
              prefetch={false}
              className="text-primary inline-block text-sm font-medium hover:underline"
            >
              {t("openArtist")}
            </Link>
          </>
        ) : (
          <>
            <div>
              <p className="text-sm font-medium">{t("galaxies.title")}</p>
              <p className="text-muted-foreground text-xs">{t("galaxies.help")}</p>
            </div>
            <ul className="max-h-[50vh] space-y-0.5 overflow-y-auto">
              {galaxies.map((c) => (
                <li key={c.index}>
                  <button
                    type="button"
                    aria-pressed={galaxy === c.index}
                    onClick={() => pickGalaxy(c.index)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                      galaxy === c.index ? "bg-muted" : "hover:bg-muted/60",
                    )}
                  >
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: galaxyColor(graph, c.index) }} />
                    <span className="min-w-0 flex-1 truncate">{c.label || t("galaxies.unnamed")}</span>
                    <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{t("artists", { count: c.size })}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground text-xs">
              {t("summary", { artists: graph.nodes.length, links: graph.edges.length })}
            </p>
          </>
        )}
      </aside>
    </div>
  );
}
