"use client";

import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

/** "Adaptive colours" switch: artist charts take the artist's colour instead of the main colour. */
export function AdaptiveSwitch({
  checked,
  onChange,
  disabled,
  id = "adaptive-colors",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  id?: string;
}) {
  const t = useTranslations("Admin.adaptive");
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium">
          {t("label")}
        </label>
        <p id={`${id}-help`} className="text-muted-foreground mt-1 text-sm leading-6">
          {t("help")}
        </p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={`${id}-help`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "focus-visible:ring-ring relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50 pointer-coarse:h-7 pointer-coarse:w-[3.25rem]",
          "pointer-coarse:before:absolute pointer-coarse:before:-inset-2",
          checked ? "bg-primary" : "bg-input",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "bg-background block size-5 rounded-full shadow-sm transition-transform pointer-coarse:size-6",
            checked ? "translate-x-[1.375rem] pointer-coarse:translate-x-[1.625rem]" : "translate-x-0.5",
          )}
        />
      </button>
    </div>
  );
}
