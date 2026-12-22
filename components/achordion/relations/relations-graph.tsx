"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { History, Loader2, LocateFixed, Maximize2, Minimize2, Minus, Plus, Route, X } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { artistColor } from "@/lib/artist-color";
import { EDGE_KINDS, type ArtistGraph, type EdgeKind } from "@/lib/artist-graph-types";
import { artistHref } from "@/lib/entity-links";
import { artistPath } from "@/lib/relations-path";
import { replayMonth, replayStep, type RelationsTimeline } from "@/lib/relations-replay";
import {
  CANVAS_BACKGROUND,
  OTHER_GALAXY_COLOR,
  RELATION_LENSES,
  RELATION_PERIODS,
  UNLINKED_COLOR,
  arrange,
  galaxyBoxes,
  galaxyColor,
  galaxyLabel,
  galaxyTitles,
  lensAvailable,
  lensColors,
  onCanvas,
  periodCounts,
  pointsBox,
  replayArrangement,
  yearOf,
  type LensColors,
  type RelationLens,
  type RelationPeriod,
} from "@/lib/relations-view";
import { cn } from "@/lib/utils";
import { RelationsEngine, type Emphasis, type EngineScene } from "./engine";
import { ArtistSearch, KindToggles, Segmented } from "./relations-controls";
import { RelationsPanel } from "./relations-panel";
import { ReplayBar } from "./relations-replay";

type Status = "empty" | "building" | "ready";
interface Payload {
  status: Status;
  progress: { done: number; total: number } | null;
  graph: ArtistGraph | null;
  periods: Record<"30d" | "1y", number[]> | null;
}

/** Nothing to show yet: the first map can arrive any second. */
const POLL_EMPTY_MS = 5_000;
/** A map is shown: only follow the collection's progress. */
const POLL_BUILDING_MS = 30_000;
/** A gesture hint stays this long. */
const HINT_MS = 2_200;
/** A canvas this much taller than wide gets the map turned on its side. */
const PORTRAIT_RATIO = 1.15;
const FRAME = "h-[62vh] min-h-[420px] max-h-[820px] sm:h-[70vh]";

const sameGraph = (a: ArtistGraph | null | undefined, b: ArtistGraph | null | undefined) =>
  !!a && !!b && a.builtAt === b.builtAt && a.nodes.length === b.nodes.length;

/** Every month of the replay glides into the next for this share of its time on screen. */
const REPLAY_GLIDE = 0.9;

interface Replay {
  timeline: RelationsTimeline;
  /** Offset from the first month. */
  month: number;
  playing: boolean;
}

/** What a shared link points at: an artist (`?artist=<MBID>`), or the way from them to another (`&to=<MBID>`). */
function linkedArtists(graph: ArtistGraph): { index: number | null; to: number | null; missing: boolean } {
  if (typeof window === "undefined") return { index: null, to: null, missing: false };
  const params = new URLSearchParams(window.location.search);
  const find = (key: string) => {
    const id = params.get(key)?.toLowerCase();
    return id ? graph.nodes.findIndex((n) => n.id.toLowerCase() === id) : null;
  };
  const [index, to] = [find("artist"), find("to")];
  return {
    index: index !== null && index >= 0 ? index : null,
    to: index !== null && index >= 0 && to !== null && to >= 0 && to !== index ? to : null,
    missing: index === -1 || to === -1,
  };
}

/** Keeps the address in step with what is chosen, so the view can be shared. */
function writeArtists(id: string | null, to: string | null = null): void {
  const url = new URL(window.location.href);
  for (const [key, value] of [["artist", id], ["to", to]] as const) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

function MapButton({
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

/** What the colours mean, for the lenses that run along a ramp. */
function LensLegend({ lens, palette }: { lens: RelationLens; palette: LensColors }) {
  const t = useTranslations("Relations");
  const first = palette.legend[0];
  const last = palette.legend[palette.legend.length - 1];
  if (!first || !last || (lens !== "discovery" && lens !== "generation")) return null;
  return (
    <div className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:ml-auto">
      <span>{t(`legend.${lens}`)}</span>
      <span className="text-foreground tabular-nums">{first.value}</span>
      {/* The ramp is drawn for the dark map: keep it on a dark chip in both themes. */}
      <span className="flex overflow-hidden rounded-sm bg-[#0c0c12] p-1" aria-hidden>
        {palette.legend.map((step) => (
          <span key={step.value} className="h-2.5 w-2" style={{ background: step.color }} />
        ))}
      </span>
      <span className="text-foreground tabular-nums">{last.value}</span>
      {palette.unknown && (
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: UNLINKED_COLOR }} aria-hidden />
          {t("legend.unknown")}
        </span>
      )}
    </div>
  );
}

/**
 * The map itself, for one build of the graph: the engine that draws it,
 * what is chosen on it, and the controls around it.
 */
function RelationsMap({
  graph,
  periods,
  status,
  progress,
  updateReady,
  onUpdate,
}: {
  graph: ArtistGraph;
  periods: Payload["periods"];
  status: Status;
  progress: Payload["progress"];
  /** A newer build is waiting: the visitor decides when the map changes under them. */
  updateReady: boolean;
  onUpdate: () => void;
}) {
  const t = useTranslations("Relations");
  const locale = useLocale();
  const keysId = useId();

  const [start] = useState(() => linkedArtists(graph));
  const [selected, setSelected] = useState<number | null>(start.index);
  const [missing, setMissing] = useState(start.missing);
  const [target, setTarget] = useState<number | null>(start.to);
  const [picking, setPicking] = useState(false);
  const [replay, setReplay] = useState<Replay | null>(null);
  const [replayLoad, setReplayLoad] = useState<"loading" | "failed" | null>(null);
  const [period, setPeriod] = useState<RelationPeriod>("all");
  const [lens, setLens] = useState<RelationLens>("galaxy");
  const [shown, setShown] = useState<ReadonlySet<EdgeKind>>(() => new Set(EDGE_KINDS));
  const [theme, setTheme] = useState<string | null>(null);
  const [galaxy, setGalaxy] = useState<number | null>(null);
  const [ring, setRing] = useState<number | null>(null);
  const [portrait, setPortrait] = useState(false);
  const [full, setFull] = useState(false);
  const [webgl, setWebgl] = useState<boolean | null>(null);
  const [engine, setEngine] = useState<RelationsEngine | null>(null);
  const [hint, setHint] = useState<"wheel" | "touch" | null>(null);
  const [mod] = useState(() =>
    typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl",
  );

  const frame = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // ── What the map shows ──────────────────────────────────────────────
  const timeline = replay?.timeline ?? null;
  const month = replay?.month ?? 0;
  const now = useMemo(() => (timeline ? replayMonth(timeline, month) : null), [timeline, month]);
  const periodListens = useMemo(
    () => periodCounts(graph, periods, timeline ? "all" : period),
    [graph, periods, period, timeline],
  );
  const counts = now?.counts ?? periodListens;
  const settled = useMemo(() => arrange(graph, periodListens, portrait), [graph, periodListens, portrait]);
  const boxes = useMemo(() => galaxyBoxes(graph, settled), [graph, settled]);
  // While replaying, artists grow where they will end up: the map doesn't move, it fills.
  const arrangement = useMemo(
    () => (now ? replayArrangement(graph, settled, now.counts, Math.max(1, ...periodListens)) : settled),
    [graph, settled, now, periodListens],
  );
  const palette = useMemo(
    () => lensColors(graph, lens, (n) => onCanvas(artistColor({ mbid: n.id, name: n.name }).bg)),
    [graph, lens],
  );
  // Galaxy names, in the visitor's language. Joined into one string so the
  // scene below only changes when a name does, whatever `t` is this render.
  const labels = graph.communities.map((_, c) => galaxyLabel(t, graph, c));
  const labelKey = labels.join("\n");
  const captions = useMemo(() => {
    const names = labelKey.split("\n");
    return galaxyTitles(graph, counts, names, locale).map((title) => ({
      ...title,
      color: lens === "galaxy" ? galaxyColor(graph, title.c) : OTHER_GALAXY_COLOR,
    }));
  }, [graph, counts, lens, labelKey, locale]);
  const scene = useMemo<EngineScene>(
    () => ({
      graph,
      counts,
      arrangement,
      colors: palette.colors,
      captions,
      replay: now && timeline ? { fresh: now.fresh, glide: replayStep(timeline.months) * REPLAY_GLIDE } : null,
    }),
    [graph, counts, arrangement, palette, captions, now, timeline],
  );
  const members = useMemo(() => {
    if (theme !== null) return graph.nodes.flatMap((n, i) => (n.themes.includes(theme) ? [i] : []));
    if (galaxy !== null) return graph.nodes.flatMap((n, i) => (n.c === galaxy ? [i] : []));
    return null;
  }, [graph, theme, galaxy]);
  const path = useMemo(
    () => (selected !== null && target !== null ? artistPath(graph, selected, target, shown) : null),
    [graph, selected, target, shown],
  );
  const emphasis = useMemo<Emphasis>(
    () => ({
      selected,
      members,
      ring: ring ?? (path ? null : target),
      path: path && { nodes: path.nodes, kinds: path.steps.map((step) => step.kinds[0]) },
    }),
    [selected, members, ring, path, target],
  );

  // ── Choosing ────────────────────────────────────────────────────────
  /** Brings the map back in view when a list under it was used (phones). */
  const reveal = () => {
    const el = frame.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.top >= 0 && rect.bottom <= window.innerHeight) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
  };

  /** Lets go of everything chosen. */
  const release = () => {
    setSelected(null);
    setTarget(null);
    setPicking(false);
    setRing(null);
    setMissing(false);
    writeArtists(null);
  };

  /** Shows the way from one artist to another, on the map and beside it. */
  const showPath = (from: number, to: number) => {
    setSelected(from);
    setTarget(to);
    setPicking(false);
    setRing(null);
    setMissing(false);
    setGalaxy(null);
    setTheme(null);
    writeArtists(graph.nodes[from].id, graph.nodes[to].id);
    const box = pointsBox(settled, artistPath(graph, from, to, shown)?.nodes ?? [from, to]);
    if (box) engine?.showBox(box);
    reveal();
  };

  const choose = (index: number | null, fromList: boolean) => {
    if (picking && selected !== null) {
      // The next artist picked is the other end. A click beside a point changes nothing: small targets are missed.
      if (index !== null && index !== selected) showPath(selected, index);
      return;
    }
    if (index === null) {
      release();
      return;
    }
    setSelected(index);
    setTarget(null);
    setMissing(false);
    setRing(null);
    writeArtists(graph.nodes[index].id);
    if (fromList) {
      engine?.focusNode(index);
      reveal();
    }
  };

  const startPicking = () => {
    setReplay(null);
    setPicking(true);
  };

  const chooseGalaxy = (c: number | null) => {
    setGalaxy(c);
    setTheme(null);
    if (c === null) {
      if (selected === null) engine?.reset();
      return;
    }
    release();
    const box = boxes[c];
    if (box) engine?.showBox(box);
    reveal();
  };

  const chooseTheme = (name: string | null) => {
    setTheme(name);
    setGalaxy(null);
    if (name === null) return;
    release();
    engine?.reset();
  };

  // ── Replay ──────────────────────────────────────────────────────────
  const loading = useRef(false);
  const startReplay = async () => {
    if (loading.current) return;
    loading.current = true;
    setReplayLoad("loading");
    try {
      const res = await fetch("/api/relations/timeline");
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as RelationsTimeline;
      // Counts follow the node order of one build. Another one means a newer map is waiting.
      if (body.builtAt !== graph.builtAt || body.counts.length !== graph.nodes.length) throw new Error("other build");
      release();
      setGalaxy(null);
      setTheme(null);
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      setReplay({ timeline: body, month: 0, playing: !calm });
      setReplayLoad(null);
      engine?.reset();
    } catch {
      setReplayLoad("failed");
    } finally {
      loading.current = false;
    }
  };

  const toggleKind = (kind: EdgeKind) =>
    setShown((cur) => {
      const next = new Set(cur);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });

  // ── Engine ──────────────────────────────────────────────────────────
  const onPick = useEffectEvent((index: number | null) => {
    // A click on empty space lets go of the artist first, then of the galaxy or theme.
    if (index === null && selected === null) {
      setGalaxy(null);
      setTheme(null);
      return;
    }
    choose(index, false);
  });
  const onHint = useEffectEvent((kind: "wheel" | "touch") => {
    setHint(kind);
    clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setHint(null), HINT_MS);
  });
  const describe = useEffectEvent((index: number) => {
    const node = graph.nodes[index];
    if (!node) return { title: "", detail: "" };
    const lead =
      lens === "discovery" && node.first > 0
        ? t("firstListen", { year: String(yearOf(node.first)) })
        : lens === "generation" && node.begin !== undefined
          ? t("begin", { year: String(node.begin) })
          : (labels[node.c] ?? "");
    const listens = t("listens", { count: counts[index] ?? 0 });
    return { title: node.name, detail: lead ? `${lead} · ${listens}` : listens };
  });

  useEffect(() => {
    if (!host.current || !overlay.current || !card.current) return;
    let live = true;
    const created = new RelationsEngine(host.current, overlay.current, card.current, {
      onSelect: (index) => onPick(index),
      onHint: (kind) => onHint(kind),
      describe: (index) => describe(index),
      onResize: (width, height) => setPortrait(height > width * PORTRAIT_RATIO),
    });
    void created.start().then((ok) => {
      if (!live) return;
      setWebgl(ok);
      if (ok) setEngine(created);
    });
    return () => {
      live = false;
      clearTimeout(hintTimer.current);
      created.destroy();
    };
  }, []);

  const openLink = useEffectEvent((map: RelationsEngine) => {
    if (start.index === null) return;
    const box = start.to !== null ? pointsBox(settled, path?.nodes ?? [start.index, start.to]) : null;
    if (box) map.showBox(box, true);
    else map.focusNode(start.index, true);
  });

  // The kinds shown go first: the first scene draws its links from them.
  useEffect(() => engine?.setShown(shown), [engine, shown]);
  useEffect(() => engine?.setScene(scene), [engine, scene]);
  useEffect(() => engine?.setEmphasis(emphasis), [engine, emphasis]);
  useEffect(() => engine?.setFree(full), [engine, full]);
  // A shared link opens on its artist, or on the way between its two.
  useEffect(() => {
    if (engine) openLink(engine);
  }, [engine]);

  // Full screen: the page behind stops scrolling, Escape leaves.
  useEffect(() => {
    if (!full) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      root.style.overflow = before;
      window.removeEventListener("keydown", onKey);
    };
  }, [full]);

  const lenses = RELATION_LENSES.filter((l) => lensAvailable(graph, l));
  const picked = selected !== null ? graph.nodes[selected] : null;
  const targeted = target !== null ? graph.nodes[target] : null;

  return (
    <div
      className={cn(
        full ? "bg-background fixed inset-0 z-50 flex flex-col gap-3 overflow-hidden p-3 sm:p-4" : "space-y-3",
      )}
    >
      {/* Controls */}
      <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Segmented
          label={t("period.label")}
          value={replay ? null : period}
          onChange={(p) => {
            setReplay(null);
            setPeriod(p);
          }}
          options={RELATION_PERIODS.map((p) => ({ value: p, label: t(`period.${p}`) }))}
        />
        {webgl && (
          <button
            type="button"
            aria-pressed={!!replay}
            disabled={replayLoad === "loading"}
            onClick={() => (replay ? setReplay(null) : void startReplay())}
            className={cn(
              "focus-visible:ring-ring inline-flex items-center justify-center gap-2 self-start rounded-md border px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 disabled:opacity-60 pointer-coarse:py-2.5",
              replay ? "bg-primary text-primary-foreground border-transparent" : "hover:bg-muted",
            )}
          >
            {replayLoad === "loading" ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <History className="size-4" aria-hidden />
            )}
            {t("replay.start")}
          </button>
        )}
        <Segmented
          label={t("color.label")}
          value={lens}
          onChange={setLens}
          options={lenses.map((l) => ({ value: l, label: t(`color.${l}`) }))}
        />
        <ArtistSearch
          graph={graph}
          onPick={(index) => choose(index, true)}
          onActive={setRing}
          className="sm:ml-auto sm:w-60"
        />
      </div>
      {replayLoad === "failed" && (
        <p role="alert" className="text-muted-foreground text-sm">
          {t("replay.error")}
        </p>
      )}
      <div className="flex shrink-0 flex-col gap-x-4 gap-y-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className={cn(full && "max-sm:hidden")}>
          <KindToggles shown={shown} onToggle={toggleKind} />
        </div>
        <LensLegend lens={lens} palette={palette} />
      </div>

      <div
        className={cn(
          "grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]",
          full && "min-h-0 flex-1 grid-rows-[minmax(0,1fr)]",
        )}
      >
        <div className={cn("min-w-0", full ? "flex min-h-0 flex-col gap-3" : "space-y-3")}>
          {/* Map */}
          <div
            ref={frame}
            className={cn("@container relative overflow-hidden rounded-xl", full ? "min-h-0 flex-1" : FRAME)}
            style={{ background: CANVAS_BACKGROUND }}
          >
            <div ref={host} className="absolute inset-0" aria-hidden />
            <canvas
              ref={overlay}
              tabIndex={webgl === false ? -1 : 0}
              role="application"
              aria-label={t("canvasLabel", { count: graph.nodes.length })}
              aria-describedby={keysId}
              className="absolute inset-0 size-full outline-none focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-inset"
            />
            <p id={keysId} className="sr-only">
              {t("keys")}
            </p>
            <div
              ref={card}
              aria-hidden
              className="pointer-events-none absolute top-0 left-0 z-10 max-w-60 rounded-md bg-white px-2.5 py-1.5 text-[#0c0c12] shadow-lg"
              style={{ visibility: "hidden" }}
            >
              <p data-title className="truncate text-xs font-semibold" />
              <p data-detail className="truncate text-xs opacity-70" />
            </div>

            {webgl === false && (
              <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/75">
                {t("noWebgl")}
              </p>
            )}
            {webgl === null && (
              <div className="absolute inset-0 flex items-center justify-center">
                <Loader2 className="size-6 animate-spin text-white/60" aria-label={t("loading")} />
              </div>
            )}

            {webgl && (
              <>
                {/* Down the side, or in a row on a narrow map (`COMPACT_WIDTH`): the engine keeps that room free. */}
                <div className="absolute top-2 right-2 flex flex-col gap-1.5 @max-[560px]:flex-row">
                  <MapButton label={t("zoomIn")} onClick={() => engine?.zoomBy(1.6)}>
                    <Plus className="size-4" aria-hidden />
                  </MapButton>
                  <MapButton label={t("zoomOut")} onClick={() => engine?.zoomBy(1 / 1.6)}>
                    <Minus className="size-4" aria-hidden />
                  </MapButton>
                  <MapButton label={t("reset")} onClick={() => engine?.reset()}>
                    <LocateFixed className="size-4" aria-hidden />
                  </MapButton>
                  <MapButton
                    label={t(full ? "exitFullscreen" : "fullscreen")}
                    pressed={full}
                    onClick={() => setFull((cur) => !cur)}
                  >
                    {full ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
                  </MapButton>
                </div>

                {/* A gesture left to the page: say how to use it on the map. Else, what the next click does. */}
                <div className="pointer-events-none absolute inset-x-3 bottom-14 flex justify-center" role="status" aria-live="polite">
                  {picking && !hint && (
                    <p className="animate-in fade-in rounded-full bg-white px-3.5 py-1.5 text-center text-xs font-medium text-[#0c0c12] shadow-lg duration-150 max-lg:hidden">
                      {t("path.pickHint")}
                    </p>
                  )}
                  {hint && (
                    <p className="animate-in fade-in rounded-full bg-white px-3.5 py-1.5 text-center text-xs font-medium text-[#0c0c12] shadow-lg duration-150">
                      {hint === "wheel" ? t("hint.wheel", { key: mod }) : t("hint.twoFingers")}
                    </p>
                  )}
                </div>

                <div
                  className={cn(
                    "pointer-events-none absolute inset-x-3 bottom-2 flex flex-wrap items-end justify-between gap-x-4 gap-y-1 text-xs text-white/70",
                    picked && "max-lg:hidden",
                  )}
                >
                  <p className="min-w-0 rounded-md bg-[#0c0c12]/85 px-1.5 py-0.5">
                    <span className="pointer-coarse:hidden">{t(full ? "hint.mouseFree" : "hint.mouse", { key: mod })}</span>
                    <span className="hidden pointer-coarse:inline">{t(full ? "hint.touchFree" : "hint.touch")}</span>
                  </p>
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    {missing && <p className="text-white/80">{t("notOnMap")}</p>}
                    {status === "building" && progress && (
                      <p>{t("building.progress", { done: progress.done, total: progress.total })}</p>
                    )}
                    {updateReady && (
                      <p className="pointer-events-auto flex items-center gap-2 text-white/80">
                        {t("update.text")}
                        <button
                          type="button"
                          onClick={onUpdate}
                          className="rounded-md bg-white/15 px-2 py-1 font-medium text-white outline-none hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/70 pointer-coarse:px-3 pointer-coarse:py-2"
                        >
                          {t("update.action")}
                        </button>
                      </p>
                    )}
                  </div>
                </div>

                {/* Small screens: the chosen artist stays in sight over the map. */}
                {picked && selected !== null && (
                  <div className="absolute inset-x-2 bottom-2 flex items-center gap-3 rounded-lg bg-[#1c1c27]/95 py-2 pr-1 pl-3 text-white shadow-lg ring-1 ring-white/10 lg:hidden">
                    <span
                      aria-hidden
                      className="size-3 shrink-0 rounded-full"
                      style={{ background: palette.colors[selected] }}
                    />
                    {picking || targeted ? (
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {targeted ? t("path.title", { from: picked.name, to: targeted.name }) : t("path.pickHint")}
                        </p>
                        <p className="truncate text-xs text-white/65">
                          {!targeted
                            ? t("path.pickFrom", { name: picked.name })
                            : path
                              ? t("path.between", { count: path.nodes.length - 2 })
                              : t("path.noneShort")}
                        </p>
                      </div>
                    ) : (
                      <div className="min-w-0 flex-1">
                        <Link
                          href={artistHref({ mbid: picked.id, name: picked.name })}
                          prefetch={false}
                          className="block truncate text-sm font-semibold underline-offset-4 hover:underline pointer-coarse:py-0.5"
                        >
                          {picked.name}
                        </Link>
                        <p className="truncate text-xs text-white/65">
                          {labels[picked.c]} · {t("listens", { count: counts[selected] ?? 0 })}
                        </p>
                      </div>
                    )}
                    {!picking && !targeted && (
                      <button
                        type="button"
                        onClick={startPicking}
                        aria-label={t("path.find")}
                        className="shrink-0 rounded-md p-2 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/70 pointer-coarse:p-3"
                      >
                        <Route className="size-4" aria-hidden />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => (picking ? setPicking(false) : choose(null, false))}
                      aria-label={t(picking ? "path.cancel" : "close")}
                      className="shrink-0 rounded-md p-2 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/70 pointer-coarse:p-3"
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {replay && now && (
            <ReplayBar
              graph={graph}
              timeline={replay.timeline}
              month={replay.month}
              now={now}
              playing={replay.playing}
              onMonth={(at) => setReplay((cur) => cur && { ...cur, month: at })}
              onPlaying={(playing) => setReplay((cur) => cur && { ...cur, playing })}
              onClose={() => setReplay(null)}
            />
          )}

          {graph.themes.length > 0 && !replay && (
            <div
              className={cn("flex shrink-0 flex-wrap items-center gap-1.5", full && "max-lg:hidden")}
              role="group"
              aria-label={t("themes.label")}
            >
              <span className="text-muted-foreground mr-1 text-xs">{t("themes.label")}</span>
              {graph.themes.slice(0, 16).map(([name, n]) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={theme === name}
                  onClick={() => chooseTheme(theme === name ? null : name)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-xs pointer-coarse:py-2",
                    theme === name ? "bg-primary text-primary-foreground border-transparent" : "hover:bg-muted",
                  )}
                >
                  {name} <span className="tabular-nums opacity-60">{n}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <RelationsPanel
          graph={graph}
          counts={counts}
          shown={shown}
          colors={palette.colors}
          selected={selected}
          galaxy={galaxy}
          onSelect={(index) => choose(index, true)}
          onGalaxy={chooseGalaxy}
          target={target}
          path={path}
          picking={picking}
          onPicking={(on) => (on ? startPicking() : setPicking(false))}
          onTarget={(index) => choose(index, true)}
          onSwap={() => {
            if (selected !== null && target !== null) showPath(target, selected);
          }}
          onRing={setRing}
          onPoint={(index) => {
            setRing(index);
            engine?.focusNode(index);
            reveal();
          }}
          onAllLinks={shown.size < EDGE_KINDS.length ? () => setShown(new Set(EDGE_KINDS)) : null}
          className={cn(full && "min-h-0 overflow-y-auto overscroll-contain pr-1 max-lg:hidden")}
        />
      </div>
    </div>
  );
}

/**
 * The Relations page's island: loads the graph the background job built
 * (`/api/relations/graph`), follows its progress while it is being
 * collected, and hands each build to the map.
 */
export function RelationsGraph() {
  const t = useTranslations("Relations");
  const [state, setState] = useState<{ shown: Payload | null; latest: Payload | null }>({ shown: null, latest: null });
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      // A hidden tab keeps its place in line without asking the server.
      if (document.hidden) {
        timer = setTimeout(load, POLL_BUILDING_MS);
        return;
      }
      try {
        const res = await fetch("/api/relations/graph");
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as Payload;
        if (stop) return;
        // The map on screen stays until the visitor asks for the newer one.
        setState((cur) => ({ latest: body, shown: cur.shown?.graph?.nodes.length ? cur.shown : body }));
        setFailed(false);
        if (body.status !== "ready") timer = setTimeout(load, body.graph?.nodes.length ? POLL_BUILDING_MS : POLL_EMPTY_MS);
      } catch {
        if (!stop) setFailed(true);
      }
    };
    void load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [attempt]);

  const { shown, latest } = state;
  if (!shown) {
    if (failed) {
      return (
        <div className="border-border/60 rounded-xl border p-8 text-center">
          <p className="text-muted-foreground text-sm">{t("error")}</p>
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
            className="hover:bg-muted mt-3 rounded-md border px-3 py-1.5 text-sm font-medium pointer-coarse:py-2.5"
          >
            {t("retry")}
          </button>
        </div>
      );
    }
    return (
      <div className={cn("flex items-center justify-center rounded-xl", FRAME)} style={{ background: CANVAS_BACKGROUND }}>
        <Loader2 className="size-6 animate-spin text-white/60" aria-label={t("loading")} />
      </div>
    );
  }

  const graph = shown.graph;
  if (!graph || graph.nodes.length === 0) {
    const building = latest?.status === "building";
    return (
      <div className="border-border/60 rounded-xl border p-8 text-center">
        <p className="font-medium">{t(building ? "building.title" : "empty.title")}</p>
        <p className="text-muted-foreground mx-auto mt-2 max-w-prose text-sm">
          {building && latest?.progress
            ? t("building.progress", { done: latest.progress.done, total: latest.progress.total })
            : t("empty.body")}
        </p>
      </div>
    );
  }

  return (
    <RelationsMap
      key={`${graph.builtAt}:${graph.nodes.length}`}
      graph={graph}
      periods={shown.periods}
      status={latest?.status ?? shown.status}
      progress={latest?.progress ?? null}
      updateReady={!!latest?.graph?.nodes.length && !sameGraph(latest.graph, graph)}
      onUpdate={() => setState((cur) => (cur.latest?.graph?.nodes.length ? { ...cur, shown: cur.latest } : cur))}
    />
  );
}
