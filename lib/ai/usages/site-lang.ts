import "server-only";

import { defaultLocale } from "@/lib/i18n/config";

/**
 * The language AI texts are written in: the instance's default
 * language (Admin › Instance or `DEFAULT_LOCALE`). One language only,
 * to keep the token count down.
 */
export function aiTextLang(): string {
  return defaultLocale();
}
