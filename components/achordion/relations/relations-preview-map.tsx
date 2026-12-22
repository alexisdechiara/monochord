"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { artistColor } from "@/lib/artist-color";
import { EDGE_KINDS, type ArtistGraph } from "@/lib/artist-graph-types";
import { artistHref } from "@/lib/entity-links";
import { CANVAS_BACKGROUND, arrange, galaxyColor, galaxyLabel, galaxyTitles, lensColors, onCanvas } from "@/lib/relations-view";
import { cn } from "@/lib/utils";
import { RelationsEngine, type EngineScene } from "./engine";
import { HoverCard, MapHint, useGestureHint, zoomKey } from "./map-overlay";

const ALL_KINDS = new Set(EDGE_KINDS);
/** Taller than wide by this much: the map is turned on its side, as in the still picture. */
const PORTRAIT_RATIO = 1.15;

/** The live map of the overview, over the still picture it replaces: every link, every artist, no settings. */
export function RelationsPreviewMap({
  onReady,
  onFail,
  onArtist,
}: {
  onReady: (engine: RelationsEngine) => void;
  onFail: () => void;
  /** The artist chosen on it (MBID), for the link to the full map. */
  onArtist: (id: string | null) => void;
}) {
  const t = useTranslations("Relations");
  const locale = useLocale();
  const host = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [graph, setGraph] = useState<ArtistGraph | null>(null);
  const [engine, setEngine] = useState<RelationsEngine | null>(null);
  const [portrait, setPortrait] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [hint, showHint] = useGestureHint();
  const [mod] = useState(zoomKey);

  const labels = graph?.communities.map((_, c) => galaxyLabel(t, graph, c)) ?? [];
  const labelKey = labels.join("\n");
  const scene = useMemo<EngineScene | null>(() => {
    if (!graph) return null;
    const counts = graph.nodes.map((n) => n.listens);
    return {
      graph,
      counts,
      arrangement: arrange(graph, counts, portrait),
      colors: lensColors(graph, "galaxy", (n) => onCanvas(artistColor({ mbid: n.id, name: n.name }).bg)).colors,
      captions: galaxyTitles(graph, counts, labelKey.split("\n"), locale).map((title) => ({ ...title, color: galaxyColor(graph, title.c) })),
    };
  }, [graph, portrait, labelKey, locale]);

  const ready = useEffectEvent(onReady);
  const fail = useEffectEvent(onFail);
  const pick = useEffectEvent((index: number | null) => {
    setSelected(index);
    onArtist(index === null ? null : (graph?.nodes[index]?.id ?? null));
  });
  const gesture = useEffectEvent(showHint);
  const describe = useEffectEvent((index: number) => {
    const node = graph?.nodes[index];
    return node
      ? { title: node.name, detail: `${labels[node.c] ?? ""} · ${t("listens", { count: node.listens })}` }
      : { title: "", detail: "" };
  });

  useEffect(() => {
    if (!host.current || !overlay.current || !card.current) return;
    let live = true;
    const created = new RelationsEngine(host.current, overlay.current, card.current, {
      onSelect: (index) => pick(index),
      onHint: (kind) => gesture(kind),
      describe: (index) => describe(index),
      onResize: (width, height) => setPortrait(height > width * PORTRAIT_RATIO),
    });
    const load = async () => {
      const res = await fetch("/api/relations/graph");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()) as { graph: ArtistGraph | null }).graph;
    };
    void Promise.all([created.start(), load()])
      .then(([ok, body]) => {
        if (!live) return;
        if (!ok || !body?.nodes.length) throw new Error("no map");
        setGraph(body);
        setEngine(created);
      })
      .catch(() => {
        if (live) fail();
      });
    return () => {
      live = false;
      created.destroy();
    };
  }, []);

  // The kinds shown go first: the first scene draws its links from them.
  useEffect(() => engine?.setShown(ALL_KINDS), [engine]);
  useEffect(() => {
    if (scene) engine?.setScene(scene);
  }, [engine, scene]);
  useEffect(() => engine?.setEmphasis({ selected, members: null, ring: null, path: null }), [engine, selected]);
  useEffect(() => {
    if (engine) ready(engine);
  }, [engine]);

  const picked = selected !== null ? graph?.nodes[selected] : null;
  return (
    <div
      className={cn("absolute inset-0 transition-opacity duration-300", engine ? "opacity-100" : "opacity-0")}
      style={{ background: CANVAS_BACKGROUND }}
    >
      <div ref={host} className="absolute inset-0" aria-hidden />
      <canvas
        ref={overlay}
        tabIndex={0}
        role="application"
        aria-label={t("canvasLabel", { count: graph?.nodes.length ?? 0 })}
        className="absolute inset-0 size-full outline-none focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-inset"
      />
      <HoverCard ref={card} />
      <div className="pointer-events-none absolute inset-x-3 bottom-14 flex justify-center" role="status" aria-live="polite">
        {hint && <MapHint>{hint === "wheel" ? t("hint.wheel", { key: mod }) : t("hint.twoFingers")}</MapHint>}
      </div>
      {picked && (
        <div className="absolute bottom-2 left-2 max-w-[calc(100%-11rem)] rounded-md bg-[#1c1c27] px-2.5 py-1.5 text-white ring-1 ring-white/10">
          <Link
            href={artistHref({ mbid: picked.id, name: picked.name })}
            prefetch={false}
            className="block truncate text-xs font-semibold underline-offset-4 hover:underline pointer-coarse:py-1"
          >
            {picked.name}
          </Link>
          <p className="truncate text-xs text-white/65">{t("listens", { count: picked.listens })}</p>
        </div>
      )}
    </div>
  );
}
