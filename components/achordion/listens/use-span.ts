import { useTranslations } from "next-intl";
import { spanParts } from "@/lib/listen-journal";

/** Prints a length of time as "48 min", "1 h" or "1 h 05". */
export function useSpan(): (seconds: number) => string {
  const t = useTranslations("Listens.span");
  return (seconds) => {
    const { h, min } = spanParts(seconds);
    if (h === 0) return t("minutes", { min });
    return min === 0 ? t("hours", { h }) : t("both", { h, min: String(min).padStart(2, "0") });
  };
}
