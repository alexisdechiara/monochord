/**
 * Base URL of an upstream API: the one set in the environment when it is
 * an http(s) URL (trailing slashes dropped), else the official one. Pure.
 */
export function apiBaseUrl(fromEnv: string | undefined, fallback: string): string {
  const raw = fromEnv?.trim().replace(/\/+$/, "");
  return raw && /^https?:\/\//i.test(raw) ? raw : fallback;
}
