"use client";

import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { saveInstanceSettingsAction, type AdminErrorCode } from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LOCALES } from "@/lib/i18n/config";

const SELECT =
  "border-input focus-visible:border-ring focus-visible:ring-ring/50 dark:bg-input/30 h-9 w-full min-w-0 rounded-lg border bg-transparent px-2 text-base outline-none focus-visible:ring-3 disabled:opacity-50 md:text-sm pointer-coarse:h-11";

const noopSubscribe = () => () => {};

function timeZones(): string[] {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return [];
  }
}

export function InstanceForm({
  initial,
  envLocked,
}: {
  initial: { timezone: string; defaultLocale: string; hasFanartKey: boolean };
  envLocked: { timezone: boolean; defaultLocale: boolean; fanartKey: boolean };
}) {
  const t = useTranslations("Admin.instance");
  const tErr = useTranslations("Admin.errors");
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const zones = useMemo(() => (isClient ? timeZones() : []), [isClient]);
  const [timezone, setTimezone] = useState(initial.timezone);
  const [locale, setLocale] = useState(initial.defaultLocale);
  const [fanartKey, setFanartKey] = useState("");
  const [hasKey, setHasKey] = useState(initial.hasFanartKey);
  const [error, setError] = useState<AdminErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function save(removeKey = false) {
    setError(null);
    startTransition(async () => {
      const res = await saveInstanceSettingsAction({
        timezone: envLocked.timezone ? undefined : timezone,
        defaultLocale: envLocked.defaultLocale ? undefined : locale,
        fanartKey: envLocked.fanartKey ? undefined : removeKey ? null : fanartKey.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (removeKey) setHasKey(false);
      else if (fanartKey.trim()) setHasKey(true);
      setFanartKey("");
      toast.success(t("saved"));
    });
  }

  const zoneList = zones.length ? zones : [timezone];

  return (
    <form
      className="bg-card flex max-w-xl flex-col gap-5 rounded-xl border p-4 sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="admin-tz">{t("timezoneLabel")}</Label>
        <select
          id="admin-tz"
          className={SELECT}
          value={timezone}
          onChange={(e) => setTimezone(e.target.value)}
          disabled={envLocked.timezone}
          aria-describedby="admin-tz-help"
        >
          {zoneList.map((z) => (
            <option key={z} value={z}>
              {z.replaceAll("_", " ")}
            </option>
          ))}
        </select>
        <p id="admin-tz-help" className="text-muted-foreground text-xs leading-5">
          {envLocked.timezone ? t("fromEnv", { name: "DISPLAY_TIMEZONE" }) : t("timezoneHelp")}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="admin-locale">{t("localeLabel")}</Label>
        <select
          id="admin-locale"
          className={SELECT}
          value={locale}
          onChange={(e) => setLocale(e.target.value)}
          disabled={envLocked.defaultLocale}
          aria-describedby="admin-locale-help"
        >
          {LOCALES.map((l) => (
            <option key={l} value={l}>
              {new Intl.DisplayNames([l], { type: "language" }).of(l) ?? l}
            </option>
          ))}
        </select>
        <p id="admin-locale-help" className="text-muted-foreground text-xs leading-5">
          {envLocked.defaultLocale ? t("fromEnv", { name: "DEFAULT_LOCALE" }) : t("localeHelp")}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="admin-fanart">{t("fanartLabel")}</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="admin-fanart"
            autoComplete="off"
            spellCheck={false}
            value={fanartKey}
            placeholder={hasKey ? t("fanartSet") : ""}
            onChange={(e) => setFanartKey(e.target.value)}
            disabled={envLocked.fanartKey}
            aria-invalid={error === "badFanartKey" || undefined}
            aria-describedby="admin-fanart-help"
          />
          {hasKey && !envLocked.fanartKey && (
            <Button
              type="button"
              variant="outline"
              className="pointer-coarse:h-11"
              disabled={pending}
              onClick={() => save(true)}
            >
              {t("fanartRemove")}
            </Button>
          )}
        </div>
        <p id="admin-fanart-help" className="text-muted-foreground text-xs leading-5">
          {envLocked.fanartKey ? t("fromEnv", { name: "FANART_API_KEY" }) : t("fanartHelp")}
        </p>
      </div>

      {error && (
        <p role="alert" className="text-destructive text-sm">
          {tErr(error)}
        </p>
      )}
      <div>
        <Button type="submit" disabled={pending} className="pointer-coarse:h-11">
          {pending ? t("saving") : t("save")}
        </Button>
      </div>
    </form>
  );
}
