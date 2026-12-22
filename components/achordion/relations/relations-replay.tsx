"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Pause, Play, X } from "lucide-react";
import type { ArtistGraph } from "@/lib/artist-graph-types";
import { monthAt, replayStep, type RelationsTimeline, type ReplayMonth } from "@/lib/relations-replay";

const BUTTON =
  "focus-visible:ring-ring flex size-9 shrink-0 items-center justify-center rounded-md outline-none focus-visible:ring-2 pointer-coarse:size-11";

/**
 * The replay's bar, under the map: play or pause, a slider over the months,
 * and what happened that month. The month itself is the map's state.
 */
export function ReplayBar({
  graph,
  timeline,
  month,
  now,
  playing,
  onMonth,
  onPlaying,
  onClose,
}: {
  graph: ArtistGraph;
  timeline: RelationsTimeline;
  /** Offset from the first month. */
  month: number;
  now: ReplayMonth;
  playing: boolean;
  onMonth: (month: number) => void;
  onPlaying: (playing: boolean) => void;
  onClose: () => void;
}) {
  const t = useTranslations("Relations.replay");
  const tr = useTranslations("Relations");
  const format = useFormatter();
  const last = timeline.months - 1;
  const step = replayStep(timeline.months);

  const next = useEffectEvent(() => {
    if (month >= last) onPlaying(false);
    else onMonth(month + 1);
  });
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => next(), step);
    return () => clearInterval(timer);
  }, [playing, step]);

  // The bar sits under the map: bring it in view with it.
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bar.current?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
  }, []);

  const name = (offset: number) => {
    const at = monthAt(timeline, offset);
    return format.dateTime(new Date(Date.UTC(at.year, at.month - 1, 15)), { month: "long", year: "numeric", timeZone: "UTC" });
  };
  const label = name(month);
  const heard = now.counts.reduce((n, c) => n + (c > 0 ? 1 : 0), 0);
  const facts = [
    tr("listens", { count: now.listens }),
    now.top !== null ? t("top", { name: graph.nodes[now.top].name }) : null,
    now.fresh.length > 0 ? t("fresh", { count: now.fresh.length }) : null,
  ].filter(Boolean);

  return (
    <section ref={bar} aria-label={t("label")} className="border-border/60 shrink-0 scroll-mb-3 rounded-xl border p-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            if (!playing && month >= last) onMonth(0);
            onPlaying(!playing);
          }}
          aria-label={t(playing ? "pause" : "play")}
          className={`${BUTTON} bg-primary text-primary-foreground hover:opacity-90`}
        >
          {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <p className="truncate text-sm font-semibold first-letter:uppercase">{label}</p>
            <p className="text-muted-foreground shrink-0 text-xs tabular-nums">{t("heard", { count: heard })}</p>
          </div>
          <input
            type="range"
            min={0}
            max={last}
            value={month}
            onChange={(e) => {
              onPlaying(false);
              onMonth(Number(e.target.value));
            }}
            aria-label={t("slider")}
            aria-valuetext={label}
            className="accent-primary block h-6 w-full cursor-pointer pointer-coarse:h-9"
          />
        </div>
        <button type="button" onClick={onClose} aria-label={t("close")} className={`${BUTTON} hover:bg-muted`}>
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {/* Two lines kept on phones, so the bar doesn't jump from month to month. */}
      <p className="text-muted-foreground mt-1 line-clamp-2 min-h-8 text-xs sm:min-h-4">{facts.join(" · ")}</p>
    </section>
  );
}
