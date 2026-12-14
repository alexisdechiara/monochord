/**
 * Public URL of this instance, read at runtime so one Docker image can
 * serve any domain: `SITE_URL`, then `AUTH_URL`, then localhost.
 * Server-side only in practice (env vars without NEXT_PUBLIC_ aren't in
 * the client bundle); client code uses `window.location.origin`.
 * Callers must render dynamically so the value isn't frozen at build.
 */
export function siteUrl(): string {
  const raw =
    process.env.SITE_URL?.trim() ||
    process.env.AUTH_URL?.trim() ||
    "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}
