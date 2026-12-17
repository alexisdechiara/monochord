"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { Check, Pipette } from "lucide-react";

import { parseColor, toHex } from "@/lib/color";
import { ACCENT_SWATCHES, MONOCHORD_ACCENT, accentPreview, sameColor } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** One round swatch, split on the diagonal: light-mode primary top-left, dark-mode primary bottom-right. */
function SplitDot({ light, dark, className }: { light: string; dark: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("block rounded-full ring-1 ring-black/10 ring-inset dark:ring-white/15", className)}
      style={{ background: `linear-gradient(135deg, ${light} 0 50%, ${dark} 50% 100%)` }}
    />
  );
}

/**
 * Material-style accent picker: a row of round swatches, each showing the colour as it will
 * look in light mode (top-left half) and dark mode (bottom-right half), plus a custom colour.
 */
export function AccentSwatches({
  value,
  onChange,
  idPrefix = "accent",
}: {
  value: string;
  onChange: (accent: string) => void;
  idPrefix?: string;
}) {
  const t = useTranslations("Admin.swatches");
  const previews = useMemo(() => ACCENT_SWATCHES.map((c) => ({ c, ...accentPreview(c) })), []);
  const isPreset = ACCENT_SWATCHES.some((c) => sameColor(c, value));
  const parsed = parseColor(value);
  const hex = parsed ? toHex(parsed) : MONOCHORD_ACCENT;
  const custom = useMemo(() => (parsed ? accentPreview(hex) : null), [hex, parsed]);

  return (
    <div role="radiogroup" aria-label={t("label")} className="flex flex-wrap gap-2.5 pointer-coarse:gap-3">
      {previews.map(({ c, light, dark }) => {
        const selected = sameColor(c, value);
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={sameColor(c, MONOCHORD_ACCENT) ? t("monochord", { hex: c }) : t("swatch", { hex: c })}
            title={c}
            onClick={() => onChange(c)}
            className={cn(
              "focus-visible:ring-ring relative grid size-10 place-items-center rounded-full transition-transform outline-none focus-visible:ring-2 focus-visible:ring-offset-2 pointer-coarse:size-11",
              selected ? "ring-foreground ring-2 ring-offset-2 ring-offset-background" : "hover:scale-105",
            )}
          >
            <SplitDot light={light} dark={dark} className="size-full" />
            {selected && (
              <Check className="absolute size-4 text-white drop-shadow-[0_1px_1px_rgb(0_0_0/0.6)]" aria-hidden />
            )}
          </button>
        );
      })}
      <label
        htmlFor={`${idPrefix}-custom`}
        className={cn(
          "focus-within:ring-ring relative grid size-10 cursor-pointer place-items-center rounded-full focus-within:ring-2 focus-within:ring-offset-2 pointer-coarse:size-11",
          !isPreset && parsed ? "ring-foreground ring-2 ring-offset-2 ring-offset-background" : "border-input border border-dashed",
        )}
      >
        {!isPreset && custom ? (
          <SplitDot light={custom.light} dark={custom.dark} className="size-full" />
        ) : null}
        <Pipette
          className={cn("absolute size-4", !isPreset && custom ? "text-white drop-shadow-[0_1px_1px_rgb(0_0_0/0.6)]" : "text-muted-foreground")}
          aria-hidden
        />
        <span className="sr-only">{t("custom")}</span>
        <input
          id={`${idPrefix}-custom`}
          type="color"
          value={hex}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}
