/**
 * Pure rules behind `lib/instance-config.ts`: the shape of
 * `instance.json`, how its fields map onto environment variables, and
 * the checks the setup wizard applies to what the owner types.
 */
import { isLocale } from "./i18n/config.ts";
import { isValidTimeZone } from "./display-timezone.ts";

export interface InstanceConfig {
  owner?: string;
  lbToken?: string;
  timezone?: string;
  defaultLocale?: string;
  fanartKey?: string;
  authSecret?: string;
  configuredAt?: string;
}

/** Environment variables the file can stand in for. */
export const CONFIG_ENV_KEYS = [
  "OWNER_USERNAME",
  "LISTENBRAINZ_TOKEN",
  "DISPLAY_TIMEZONE",
  "DEFAULT_LOCALE",
  "FANART_API_KEY",
  "AUTH_SECRET",
] as const;

export type ConfigEnvKey = (typeof CONFIG_ENV_KEYS)[number];

export function envOverrides(c: InstanceConfig): Record<ConfigEnvKey, string | undefined> {
  return {
    OWNER_USERNAME: c.owner,
    LISTENBRAINZ_TOKEN: c.lbToken,
    DISPLAY_TIMEZONE: c.timezone,
    DEFAULT_LOCALE: c.defaultLocale,
    FANART_API_KEY: c.fanartKey,
    AUTH_SECRET: c.authSecret,
  };
}

const str = (v: unknown, max = 500): string | undefined =>
  typeof v === "string" && v.trim() && v.length <= max ? v.trim() : undefined;

/** Parse the file, keeping only well-formed string fields. Never throws. */
export function parseInstanceConfig(raw: string): InstanceConfig {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!data || typeof data !== "object") return {};
  const d = data as Record<string, unknown>;
  const out: InstanceConfig = {};
  for (const key of [
    "owner",
    "lbToken",
    "timezone",
    "defaultLocale",
    "fanartKey",
    "authSecret",
    "configuredAt",
  ] as const) {
    const v = str(d[key]);
    if (v) out[key] = v;
  }
  return out;
}

export type SettingsInput = {
  timezone?: string | null;
  defaultLocale?: string | null;
  fanartKey?: string | null;
};

export type SettingsCheck =
  | { ok: true; value: Pick<InstanceConfig, "timezone" | "defaultLocale" | "fanartKey"> }
  | { ok: false; error: "badTimezone" | "badLocale" | "badFanartKey" };

/** Validate the wizard's optional settings. Empty means "use the default". */
export function checkSettings(input: SettingsInput): SettingsCheck {
  const timezone = input.timezone?.trim() || undefined;
  const defaultLocale = input.defaultLocale?.trim().toLowerCase() || undefined;
  const fanartKey = input.fanartKey?.trim() || undefined;
  if (timezone && !isValidTimeZone(timezone)) return { ok: false, error: "badTimezone" };
  if (defaultLocale && !isLocale(defaultLocale)) return { ok: false, error: "badLocale" };
  if (fanartKey && !/^[A-Za-z0-9]{16,64}$/.test(fanartKey)) {
    return { ok: false, error: "badFanartKey" };
  }
  return { ok: true, value: { timezone, defaultLocale, fanartKey } };
}

/** A ListenBrainz user token looks like a UUID; reject anything else early. */
export function looksLikeLbToken(raw: string | null | undefined): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    raw?.trim() ?? "",
  );
}
