/**
 * Time zone used to bucket listens into days, months and hours, and to
 * display dates: `DISPLAY_TIMEZONE`, or Europe/Paris. An unknown zone
 * falls back to UTC instead of throwing at render time.
 */
export function displayTimeZone(): string {
  const tz = process.env.DISPLAY_TIMEZONE?.trim() || "Europe/Paris";
  return isValidTimeZone(tz) ? tz : "UTC";
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
