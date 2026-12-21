"use client";

import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

/**
 * Cumulative listens of the top artists over the period. Labels and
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
  const config: ChartConfig = Object.fromEntries(
    series.map((s, i) => [`s${i}`, { label: s.name, color: s.color }]),
  );
  const data = units.map((label, u) => ({
    label,
    ...Object.fromEntries(series.map((s, i) => [`s${i}`, s.values[u]])),
  }));
  return (
    <ChartContainer config={config} className="aspect-auto h-64 w-full" aria-hidden>
      <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" fontSize={12} />
        <YAxis tickLine={false} axisLine={false} width={40} fontSize={12} allowDecimals={false} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <ChartLegend content={<ChartLegendContent />} />
        {series.map((_, i) => (
          <Line
            key={i}
            dataKey={`s${i}`}
            type="monotone"
            stroke={`var(--color-s${i})`}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ChartContainer>
  );
}
