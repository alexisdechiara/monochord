/**
 * Relative-time helper + `<RelativeTime>` component.
 *
 * The helper formats a unix-seconds timestamp as a human-friendly
 * relative string ("2h ago", "3d ago") relative to *now*. Because it
 * reads `Date.now()` implicitly during render, server-side and
 * client-side renders that straddle a minute / hour boundary produce
 * different strings — the canonical hydration mismatch for any
 * "X ago" UI.
 *
 * `<RelativeTime>` wraps the formatted string in an element with
 * `suppressHydrationWarning`, so React tolerates the SSR/CSR drift.
 * The visible text always reflects the client's clock once
 * hydrated, which is the more accurate value anyway.
 */

import { useLocale } from "next-intl";

interface RelativeTimeProps {
  /** Unix seconds — the moment being described as "ago". */
  value: number;
  /** Render as `<time>` (with `dateTime` attr) instead of `<span>`.
   *  Use for actual timestamps the user might want a screen-reader
   *  to expose; spans are fine for inline narrative copy. */
  asTime?: boolean;
  className?: string;
}

export function RelativeTime({
  value,
  asTime = false,
  className,
}: RelativeTimeProps) {
  const locale = useLocale();
  const text = relativeTime(value, locale);
  if (asTime) {
    return (
      <time
        dateTime={new Date(value * 1000).toISOString()}
        className={className}
        suppressHydrationWarning
      >
        {text}
      </time>
    );
  }
  return (
    <span className={className} suppressHydrationWarning>
      {text}
    </span>
  );
}

/**
 * Format a unix-seconds timestamp as a short localized relative
 * string ("5 min ago" / "il y a 5 min"), or a localized date once the
 * gap is older than a week.
 *
 * Pure function — exported for callers that need the string itself
 * (e.g. inside a tooltip / aria-label) rather than the wrapping
 * component. Most UI should prefer `<RelativeTime>` so the
 * hydration-warning suppression lives in one place.
 */
export function relativeTime(unixSeconds: number, locale: string): string {
  const now = Math.floor(Date.now() / 1000);
  const diff = now - unixSeconds;
  const rtf = new Intl.RelativeTimeFormat(locale, {
    numeric: "auto",
    style: "short",
  });
  if (diff < 60) return rtf.format(0, "second");
  if (diff < 3600) return rtf.format(-Math.floor(diff / 60), "minute");
  if (diff < 86400) return rtf.format(-Math.floor(diff / 3600), "hour");
  if (diff < 86400 * 7) return rtf.format(-Math.floor(diff / 86400), "day");
  const date = new Date(unixSeconds * 1000);
  return date.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    year: diff > 86400 * 365 ? "numeric" : undefined,
  });
}
