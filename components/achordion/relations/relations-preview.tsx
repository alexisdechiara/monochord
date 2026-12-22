"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight, Loader2, LocateFixed, Minus, Plus } from "lucide-react";
import type { RelationsEngine } from "./engine";
import { MapButton } from "./map-overlay";

/** The live map weighs too much for every visit of the overview: it is fetched when someone reaches for it. */
const PreviewMap = dynamic(() => import("./relations-preview-map").then((m) => m.RelationsPreviewMap), { ssr: false });

type MapState = "still" | "loading" | "live" | "failed";
type Move = (engine: RelationsEngine) => void;

/**
 * The overview's map: the still picture (`children`) until the visitor
 * points at it, touches it or uses its buttons, then the live map over it,
 * to move around, zoom, and pick an artist.
 */
export function RelationsPreview({ children }: { children: React.ReactNode }) {
  const t = useTranslations("Relations");
  const [state, setState] = useState<MapState>("still");
  const [engine, setEngine] = useState<RelationsEngine | null>(null);
  /** A button pressed before the map was there. */
  const [waiting, setWaiting] = useState<Move | null>(null);
  const [artist, setArtist] = useState<string | null>(null);

  const load = () => setState((cur) => (cur === "still" ? "loading" : cur));
  const move = (how: Move) => {
    if (engine) how(engine);
    else {
      setWaiting(() => how);
      load();
    }
  };

  return (
    <div
      className="@container relative overflow-hidden rounded-lg bg-[#0c0c12]"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") load();
      }}
      onPointerDown={load}
    >
      {children}
      {(state === "loading" || state === "live") && (
        <PreviewMap
          onReady={(created) => {
            setEngine(created);
            setState("live");
            waiting?.(created);
          }}
          onFail={() => setState("failed")}
          onArtist={setArtist}
        />
      )}
      {state !== "failed" && (
        <div className="absolute top-2 right-2 flex flex-col gap-1.5 @max-[560px]:flex-row">
          <MapButton label={t("zoomIn")} onClick={() => move((map) => map.zoomBy(1.6))}>
            <Plus className="size-4" aria-hidden />
          </MapButton>
          <MapButton label={t("zoomOut")} onClick={() => move((map) => map.zoomBy(1 / 1.6))}>
            <Minus className="size-4" aria-hidden />
          </MapButton>
          <MapButton label={t("reset")} onClick={() => move((map) => map.reset())}>
            <LocateFixed className="size-4" aria-hidden />
          </MapButton>
        </div>
      )}
      {state === "loading" && (
        <Loader2 className="absolute top-3 left-3 size-5 animate-spin text-white/60" aria-label={t("loading")} />
      )}
      <Link
        href={artist ? `/relations?artist=${artist}` : "/relations"}
        prefetch={false}
        className="absolute right-2 bottom-2 inline-flex items-center gap-1.5 rounded-md bg-[#1c1c27] px-2.5 py-1.5 text-xs font-medium text-white ring-1 ring-white/10 transition-colors outline-none hover:bg-[#2a2a38] focus-visible:ring-2 focus-visible:ring-white/70 pointer-coarse:py-3.5"
      >
        {t("preview.open")}
        <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </div>
  );
}
