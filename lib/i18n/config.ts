/**
 * Interface languages. Pure module (server + client safe).
 *
 * The visitor's language is picked from the `NEXT_LOCALE` cookie when
 * set, otherwise from the browser's `Accept-Language` header, otherwise
 * from `DEFAULT_LOCALE` (env), otherwise English. To add a language:
 * add its code here and a matching `messages/<code>.json`.
 */
export const LOCALES = ["en", "fr"] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_COOKIE = "NEXT_LOCALE";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function defaultLocale(env: string | undefined = process.env.DEFAULT_LOCALE): Locale {
  const v = env?.trim().toLowerCase();
  return isLocale(v) ? v : "en";
}

/**
 * Best supported locale for an `Accept-Language` header value, honouring
 * q-weights and matching on the primary subtag (`fr-CA` → `fr`).
 * Returns null when nothing matches.
 */
export function matchAcceptLanguage(header: string | null | undefined): Locale | null {
  if (!header) return null;
  const ranked = header
    .split(",")
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params
        .map((p) => p.trim())
        .find((p) => p.startsWith("q="));
      const weight = q ? Number(q.slice(2)) : 1;
      return { tag: tag.trim().toLowerCase(), weight: Number.isFinite(weight) ? weight : 0, index };
    })
    .filter((x) => x.tag && x.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  for (const { tag } of ranked) {
    const primary = tag.split("-")[0];
    if (isLocale(primary)) return primary;
  }
  return null;
}

/** Resolve the locale from a cookie value and an Accept-Language header. */
export function resolveLocale(
  cookieValue: string | null | undefined,
  acceptLanguage: string | null | undefined,
  fallback: Locale = defaultLocale(),
): Locale {
  if (isLocale(cookieValue)) return cookieValue;
  return matchAcceptLanguage(acceptLanguage) ?? fallback;
}

/** BCP 47 tag used for Intl formatting (dates, numbers). */
export function intlTag(locale: Locale): string {
  return locale === "fr" ? "fr-FR" : "en-GB";
}
