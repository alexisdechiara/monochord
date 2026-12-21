"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { bumpRanks } from "@/lib/data-viz";
import { cn } from "@/lib/utils";

type Mode = "total" | "rank";

/**
 * The top artists over the period, either as cumulative listens or as a
 * bump chart of their rank at each step (who overtook whom). Labels and
 * colours come from the server (plain strings); the text summary next
 * to it carries the same information for screen readers.
 */
export function RaceChart({
  units,
  series,
}: {
  units: string[];
  series: Array<{ name: string; color: string; values: number[] }>;
}) {
  const t = useTranslations("Stats.race");
  const [mode, setMode] = useState<Mode>("total");
  const ranks = mode === "rank" ? bumpRanks(series.map((s) => s.values)) : null;
  const config: ChartConfig = Object.fromEntries(
    series.map((s, i) => [`s${i}`, { label: s.name, color: s.color }]),
  );
  const data = units.map((label, u) => ({
    label,
    ...Object.fromEntries(series.map((s, i) => [`s${i}`, ranks ? ranks[i][u] : s.values[u]])),
  }));
  return (
    <div className="space-y-3">
      <div role="group" aria-label={t("modeLabel")} className="bg-muted inline-flex rounded-lg p-0.5">
        {(["total", "rank"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition-colors pointer-coarse:px-3 pointer-coarse:py-2",
              mode === m ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(m === "total" ? "modeTotal" : "modeRank")}
          </button>
        ))}
      </div>
      <ChartContainer config={config} className="aspect-auto h-64 w-full" aria-hidden>
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" fontSize={12} />
          {ranks ? (
            <YAxis
              tickLine={false}
              axisLine={false}
              width={32}
              fontSize={12}
              reversed
              allowDecimals={false}
              domain={[1, Math.max(1, series.length)]}
              ticks={series.map((_, i) => i + 1)}
              tickFormatter={(v: number) => `#${v}`}
            />
          ) : (
            <YAxis tickLine={false} axisLine={false} width={40} fontSize={12} allowDecimals={false} />
          )}
          <ChartTooltip content={<ChartTooltipContent />} />
          <ChartLegend content={<ChartLegendContent />} />
          {series.map((_, i) => (
            <Line
              key={i}
              dataKey={`s${i}`}
              type={ranks ? "linear" : "monotone"}
              stroke={`var(--color-s${i})`}
              strokeWidth={ranks ? 2.5 : 2}
              dot={ranks ? { r: 3 } : false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ChartContainer>
    </div>
  );
}
