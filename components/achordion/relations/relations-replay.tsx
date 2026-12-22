"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Pause, Play, X } from "lucide-react";
import type { ArtistGraph } from "@/lib/artist-graph-types";
import { dateAt, replayMonth, type RelationsTimeline } from "@/lib/relations-replay";
import type { RelationsEngine } from "./engine";

const BUTTON =
  "focus-visible:ring-ring flex size-9 shrink-0 items-center justify-center rounded-md outline-none focus-visible:ring-2 pointer-coarse:size-11";
const SPEEDS = [0.5, 1, 2, 4] as const;

/**
 * The replay's bar, under the map: play or pause, a slider over the days,
 * the speed, and what the month was made of so far. The engine keeps the
 * clock; the bar only follows it.
 */
export function ReplayBar({
  graph,
  timeline,
  engine,
  onClose,
}: {
  graph: ArtistGraph;
  timeline: RelationsTimeline;
  engine: RelationsEngine;
  onClose: () => void;
}) {
  const t = useTranslations("Relations.replay");
  const tr = useTranslations("Relations");
  const format = useFormatter();
  const day = useSyncExternalStore(engine.watchReplay, engine.replayDay, () => 0);
  const playing = useSyncExternalStore(engine.watchReplay, engine.replayPlaying, () => false);
  const [speed, setSpeed] = useState(1);
  const month = useMemo(() => replayMonth(timeline, day), [timeline, day]);

  // The bar sits under the map: bring it in view with it.
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bar.current?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
  }, []);

  const date = dateAt(timeline, day);
  const label = format.dateTime(date, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const facts = [
    t("month", { month: format.dateTime(date, { month: "long", timeZone: "UTC" }), listens: tr("listens", { count: month.listens }) }),
    month.top !== null ? t("top", { name: graph.nodes[month.top].name }) : null,
    month.fresh > 0 ? t("fresh", { count: month.fresh }) : null,
  ].filter(Boolean);
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(speed as (typeof SPEEDS)[number]) + 1) % SPEEDS.length];

  return (
    <section ref={bar} aria-label={t("label")} className="border-border/60 shrink-0 scroll-mb-3 rounded-xl border p-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => engine.playReplay(!playing)}
          aria-label={t(playing ? "pause" : "play")}
          className={`${BUTTON} bg-primary text-primary-foreground hover:opacity-90`}
        >
          {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <p className="truncate text-sm font-semibold tabular-nums">{label}</p>
            <p className="text-muted-foreground shrink-0 text-xs tabular-nums max-sm:hidden">{t("heard", { count: month.heard })}</p>
          </div>
          <input
            type="range"
            min={0}
            max={timeline.days - 1}
            value={day}
            onChange={(e) => engine.seekReplay(Number(e.target.value))}
            aria-label={t("slider")}
            aria-valuetext={label}
            className="accent-primary block h-6 w-full cursor-pointer pointer-coarse:h-9"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setSpeed(nextSpeed);
            engine.setReplaySpeed(nextSpeed);
          }}
          aria-label={t("speed", { speed: format.number(speed) })}
          className={`${BUTTON} hover:bg-muted border text-xs font-medium tabular-nums`}
        >
          ×{format.number(speed)}
        </button>
        <button type="button" onClick={onClose} aria-label={t("close")} className={`${BUTTON} hover:bg-muted`}>
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {/* Two lines kept on phones, so the bar doesn't jump from month to month. */}
      <p className="text-muted-foreground mt-1 line-clamp-2 min-h-8 text-xs sm:min-h-4">
        <span className="sm:hidden">{t("heard", { count: month.heard })} · </span>
        {facts.join(" · ")}
      </p>
    </section>
  );
}
