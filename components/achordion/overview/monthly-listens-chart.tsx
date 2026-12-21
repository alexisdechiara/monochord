"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceDot, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import type { MonthDiscovery } from "@/lib/listening-memories";
import { artistHref } from "@/lib/entity-links";
import type { MonthCount } from "@/lib/overview-stats";
import { cn } from "@/lib/utils";

type View = "bars" | "line" | "both";
const VIEWS: Array<{ value: View; key: "viewBars" | "viewLine" | "viewBoth" }> = [
  { value: "bars", key: "viewBars" },
  { value: "line", key: "viewLine" },
  { value: "both", key: "viewBoth" },
];

/** Segmented control for bar / line / both, shared by period charts. */
export function ChartViewSwitch({ value, onChange }: { value: View; onChange: (v: View) => void }) {
  const t = useTranslations("Overview");
  return (
    <div role="group" aria-label={t("viewLabel")} className="bg-muted inline-flex shrink-0 self-start rounded-lg p-0.5">
      {VIEWS.map((v) => (
        <button
          key={v.value}
          type="button"
          aria-pressed={value === v.value}
          onClick={() => onChange(v.value)}
          className={cn(
            "rounded-md px-2.5 py-1 text-xs font-medium transition-colors pointer-coarse:px-3 pointer-coarse:py-2",
            value === v.value
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t(v.key)}
        </button>
      ))}
    </div>
  );
}

/**
 * Listens per month over 12 months, as bars, a line or both. The
 * switch sits above the chart; `summaryId` points to the text summary
 * rendered next to it for screen readers.
 */
export function MonthlyListensChart({
  months,
  summary,
  discoveries = {},
}: {
  months: MonthCount[];
  summary: string;
  /** "YYYY-MM" → artist first heard that month who became a favourite (event markers). */
  discoveries?: Record<string, MonthDiscovery>;
}) {
  const t = useTranslations("Overview");
  const format = useFormatter();
  const [view, setView] = useState<View>("bars");
  const label = (m: MonthCount, month: "short" | "long") =>
    format.dateTime(new Date(Date.UTC(m.year, m.month - 1, 15)), {
      month,
      year: month === "long" ? "numeric" : undefined,
      timeZone: "UTC",
    });
  const [picked, setPicked] = useState<number>(() => months.length - 1);
  const data = months.map((m) => ({
    key: `${m.year}-${String(m.month).padStart(2, "0")}`,
    short: label(m, "short"),
    long: m.current ? t("monthsCurrent", { month: label(m, "long") }) : label(m, "long"),
    listens: m.count,
    current: m.current,
  }));
  const pick = data[picked] ?? data[data.length - 1];
  const found = pick ? discoveries[pick.key] : undefined;
  const marked = data.filter((d) => discoveries[d.key]);
  const config = {
    listens: { label: t("listensLabel"), color: "var(--chart-1)" },
  } satisfies ChartConfig;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <ChartViewSwitch value={view} onChange={setView} />
      <figure className="min-w-0">
        <ChartContainer config={config} className="aspect-auto h-48 w-full" aria-hidden>
          <ComposedChart
            data={data}
            margin={{ top: 4, right: 4, left: 0, bottom: 0 }}
            onClick={(state) => {
              const i = Number(state?.activeTooltipIndex);
              if (Number.isInteger(i) && i >= 0) setPicked(i);
            }}
            className="cursor-pointer"
          >
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis dataKey="short" tickLine={false} axisLine={false} interval="preserveStartEnd" fontSize={12} />
            <YAxis tickLine={false} axisLine={false} width={40} fontSize={12} allowDecimals={false} />
            <ChartTooltip
              cursor={{ fill: "var(--muted)" }}
              content={
                <ChartTooltipContent
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.long ?? ""}
                />
              }
            />
            {view !== "line" && (
              <Bar
                dataKey="listens"
                fill="var(--color-listens)"
                fillOpacity={view === "both" ? 0.35 : 1}
                radius={[3, 3, 0, 0]}
                isAnimationActive={false}
              >
                {data.map((d) => (
                  // The current month isn't over: lighter, with a dashed edge.
                  <Cell
                    key={d.key}
                    fillOpacity={d.current || view === "both" ? 0.35 : 1}
                    stroke={d.current ? "var(--color-listens)" : undefined}
                    strokeDasharray={d.current ? "3 3" : undefined}
                  />
                ))}
              </Bar>
            )}
            {view !== "bars" && (
              <Line
                dataKey="listens"
                type="monotone"
                stroke="var(--color-listens)"
                strokeWidth={2}
                dot={{ r: 2.5 }}
                isAnimationActive={false}
              />
            )}
            {marked.map((d) => (
              <ReferenceDot
                key={`ev-${d.key}`}
                x={d.short}
                y={d.listens}
                ifOverflow="extendDomain"
                // Drawn just above the bar so it shows on any bar colour.
                shape={(props: { cx?: number; cy?: number }) => (
                  <circle
                    cx={props.cx}
                    cy={(props.cy ?? 0) - 9}
                    r={4}
                    fill="var(--foreground)"
                    stroke="var(--background)"
                    strokeWidth={2}
                  />
                )}
              />
            ))}
          </ComposedChart>
        </ChartContainer>
        <figcaption className="sr-only">{summary}</figcaption>
      </figure>
      {pick && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <label className="text-muted-foreground flex items-center gap-1.5">
            <span className="sr-only">{t("monthPickLabel")}</span>
            <select
              value={picked}
              onChange={(e) => setPicked(Number(e.target.value))}
              className="border-border bg-background text-foreground rounded-md border px-2 py-1 text-sm first-letter:uppercase pointer-coarse:py-2"
            >
              {data.map((d, i) => (
                <option key={d.key} value={i}>
                  {d.long}
                </option>
              ))}
            </select>
          </label>
          <span className="tabular-nums">{t("monthPickCount", { count: pick.listens })}</span>
          {pick.listens > 0 && (
            <Link
              href={`/listens?month=${pick.key}`}
              prefetch={false}
              className="text-primary inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline pointer-coarse:py-2"
            >
              {t("monthPickLink")}
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          )}
          {found && (
            <span className="text-muted-foreground basis-full text-xs pointer-coarse:text-sm">
              <span aria-hidden className="bg-foreground mr-1.5 inline-block size-2 rounded-full align-middle" />
              {t.rich("monthDiscovery", {
                name: found.name,
                count: found.count,
                artist: (chunks) => (
                  <Link
                    href={artistHref({ mbid: found.mbid, name: found.name })}
                    prefetch={false}
                    className="text-foreground inline-block font-medium underline-offset-4 hover:underline pointer-coarse:py-1"
                  >
                    {chunks}
                  </Link>
                ),
              })}
            </span>
          )}
        </div>
      )}
      {marked.length > 0 && !found && (
        <p className="text-muted-foreground text-xs">
          <span aria-hidden className="bg-foreground mr-1.5 inline-block size-2 rounded-full align-middle" />
          {t("monthDiscoveryLegend")}
        </p>
      )}
    </div>
  );
}
