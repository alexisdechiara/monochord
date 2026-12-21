import { useTranslations } from "next-intl";
import type { GenreActivityEntry } from "@/lib/lb-stats";
import { genreShares } from "@/lib/genre-shares";
import { DistributionBar } from "@/components/ui/distribution-bar";

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

/**
 * Genre shares as one split bar with a legend of percentages that add up
 * to 100 (`<DistributionBar>`); the long tail is grouped as "Other", in grey.
 */
export function GenreBar({ entries }: { entries: GenreActivityEntry[] }) {
  const t = useTranslations("Overview");
  const shares = genreShares(entries);
  return (
    <DistributionBar
      items={shares.map((s, i) => ({
        id: s.other ? "__other" : s.genre,
        label: s.other ? t("genresOther") : s.genre,
        value: s.share,
        color: s.other ? "color-mix(in oklab, var(--muted-foreground) 30%, transparent)" : COLORS[i % COLORS.length],
      }))}
    />
  );
}
