import { useFormatter, useTranslations } from "next-intl";
import type { GenreActivityEntry } from "@/lib/lb-stats";
import { genreShares } from "@/lib/genre-shares";

const COLORS = ["bg-chart-1", "bg-chart-2", "bg-chart-3", "bg-chart-4", "bg-chart-5"] as const;

/** One stacked bar of genre shares with a legend underneath. */
export function GenreBar({ entries }: { entries: GenreActivityEntry[] }) {
  const t = useTranslations("Overview");
  const format = useFormatter();
  const shares = genreShares(entries);
  const pct = (n: number) => format.number(n, { style: "percent", maximumFractionDigits: 0 });
  const name = (s: (typeof shares)[number]) => (s.other ? t("genresOther") : s.genre);
  const summary = t("genresSummary", {
    values: shares.map((s) => `${name(s)} ${pct(s.share)}`).join(", "),
  });
  return (
    <figure className="flex min-w-0 flex-col gap-4">
      <div className="animate-grow-x flex h-4 w-full overflow-hidden rounded-full" aria-hidden>
        {shares.map((s, i) => (
          <span
            key={s.other ? "__other" : s.genre}
            className={s.other ? "bg-muted-foreground/30" : COLORS[i % COLORS.length]}
            style={{ width: `${s.share * 100}%` }}
          />
        ))}
      </div>
      <ul className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2" aria-hidden>
        {shares.map((s, i) => (
          <li key={s.other ? "__other" : s.genre} className="flex min-w-0 items-center gap-2">
            <span className={`size-2.5 shrink-0 rounded-full ${s.other ? "bg-muted-foreground/30" : COLORS[i % COLORS.length]}`} />
            <span className="min-w-0 flex-1 truncate">{name(s)}</span>
            <span className="text-muted-foreground tabular-nums text-xs">{pct(s.share)}</span>
          </li>
        ))}
      </ul>
      <figcaption className="sr-only">{summary}</figcaption>
    </figure>
  );
}
