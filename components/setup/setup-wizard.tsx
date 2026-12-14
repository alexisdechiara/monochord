"use client";

import { useMemo, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { LOCALES } from "@/lib/i18n/config";
import {
  checkSetupTokenAction,
  completeSetupAction,
  signInWithMetaBrainzAction,
  type SetupErrorCode,
} from "@/app/(auth)/setup/actions";

type StepId = "account" | "token" | "preferences" | "done";

type EnvLocked = {
  timezone: boolean;
  defaultLocale: boolean;
  fanartKey: boolean;
};

const LB_SETTINGS_URL = "https://listenbrainz.org/settings/";
const FANART_URL = "https://fanart.tv/get-an-api-key/";

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-foreground font-medium underline underline-offset-4"
    >
      {children}
    </a>
  );
}

const noopSubscribe = () => () => {};

function timeZones(): string[] {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return [];
  }
}

/**
 * First-visit setup, in the spirit of shadcn's login blocks: one centred
 * card, one question per step, a step indicator above.
 *
 * - "token" mode (no MetaBrainz app in the environment): the first step
 *   asks for the ListenBrainz token, whose account becomes the owner.
 * - "metabrainz" mode: the first step is the MetaBrainz redirect, which
 *   only lets OWNER_USERNAME in; the owner then lands on the optional
 *   token step (the token is what allows loves and deletions).
 *
 * Every value is checked again on the server when the setup finishes.
 */
export function SetupWizard({
  mode,
  claimedBy,
  fixedOwner,
  locale,
  envLocked,
  initialError,
}: {
  mode: "token" | "metabrainz";
  /** The owner, when already signed in (back to finish the setup). */
  claimedBy: string | null;
  /** OWNER_USERNAME from the environment: only that account's token is accepted. */
  fixedOwner: string | null;
  locale: string;
  envLocked: EnvLocked;
  initialError: SetupErrorCode | null;
}) {
  const t = useTranslations("Setup");
  const steps: StepId[] =
    mode === "metabrainz"
      ? ["account", "token", "preferences", "done"]
      : ["account", "preferences", "done"];
  const [step, setStep] = useState<StepId>(
    claimedBy ? (mode === "metabrainz" ? "token" : "preferences") : "account",
  );
  const index = steps.indexOf(step);

  const [token, setToken] = useState("");
  const [owner, setOwner] = useState<string | null>(claimedBy);
  // The browser's zone list and current zone only exist on the client:
  // read them after hydration so the server HTML matches.
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const zones = useMemo(() => (isClient ? timeZones() : []), [isClient]);
  const browserTz = isClient ? Intl.DateTimeFormat().resolvedOptions().timeZone || "" : "";
  const [timezoneChoice, setTimezone] = useState("");
  const timezone = timezoneChoice || browserTz;
  const [defaultLocale, setDefaultLocale] = useState(locale);
  const [fanartKey, setFanartKey] = useState("");
  const [error, setError] = useState<SetupErrorCode | null>(initialError);
  const [pending, startTransition] = useTransition();

  function goTo(next: StepId) {
    setError(null);
    setStep(next);
  }

  function verifyToken() {
    setError(null);
    startTransition(async () => {
      const res = await checkSetupTokenAction(token);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (!claimedBy) setOwner(res.userName);
      goTo("preferences");
    });
  }

  function finish() {
    setError(null);
    startTransition(async () => {
      const res = await completeSetupAction({
        token,
        timezone: envLocked.timezone ? undefined : timezone,
        defaultLocale: envLocked.defaultLocale ? undefined : defaultLocale,
        fanartKey: envLocked.fanartKey ? undefined : fanartKey,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOwner(res.owner);
      goTo("done");
    });
  }

  const errorBox = error ? (
    <p
      role="alert"
      className="border-destructive/30 bg-destructive/5 text-foreground rounded-lg border px-3 py-2 text-sm"
    >
      {t(`errors.${error}`)}
    </p>
  ) : null;

  return (
    <div className="flex flex-col gap-4">
      <ol
        aria-label={t("stepsLabel")}
        className={cn("grid gap-2", steps.length === 4 ? "grid-cols-4" : "grid-cols-3")}
      >
        {steps.map((id, i) => (
          <li
            key={id}
            aria-current={i === index ? "step" : undefined}
            className="flex min-w-0 flex-col gap-1.5"
          >
            <span
              className={cn(
                "h-1 rounded-full",
                i <= index ? "bg-primary" : "bg-border",
              )}
            />
            <span
              className={cn(
                "truncate text-xs",
                i === index ? "text-foreground font-medium" : "text-muted-foreground",
              )}
            >
              {t(`steps.${id}`)}
            </span>
          </li>
        ))}
      </ol>

      <section className="bg-card overflow-hidden rounded-2xl border p-6 shadow-sm sm:p-8">
        <p className="text-muted-foreground text-xs">
          {t("stepOf", { current: index + 1, total: steps.length })}
        </p>

        {step === "account" && mode === "metabrainz" && (
          <form action={signInWithMetaBrainzAction} className="mt-2 flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{t("account.title")}</h1>
              <p className="text-muted-foreground text-sm leading-6">{t("accountMb.intro")}</p>
            </div>
            {errorBox}
            <Button type="submit" size="lg" className="w-full pointer-coarse:h-11">
              {t("accountMb.button")}
            </Button>
          </form>
        )}

        {step === "token" && (
          <form
            className="mt-2 flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (token.trim()) verifyToken();
              else goTo("preferences");
            }}
          >
            <div className="flex flex-col gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{t("token.title")}</h1>
              <p className="text-muted-foreground text-sm leading-6">
                {t("token.intro", { name: owner ?? "" })}
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="setup-token">{t("account.tokenLabel")}</Label>
              <Input
                id="setup-token"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                aria-invalid={
                  error === "tokenFormat" ||
                  error === "tokenInvalid" ||
                  error === "tokenNotOwner" ||
                  undefined
                }
                aria-describedby="setup-token-help"
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              />
              <p id="setup-token-help" className="text-muted-foreground text-xs leading-5">
                {t.rich("account.tokenHelp", {
                  link: (c) => <ExternalLink href={LB_SETTINGS_URL}>{c}</ExternalLink>,
                })}
              </p>
            </div>
            {errorBox}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              <Button
                type="button"
                variant="ghost"
                size="lg"
                className="pointer-coarse:h-11"
                onClick={() => {
                  setToken("");
                  goTo("preferences");
                }}
                disabled={pending}
              >
                {t("token.skip")}
              </Button>
              <Button type="submit" size="lg" className="pointer-coarse:h-11" disabled={pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />}
                {pending ? t("account.verifying") : t("next")}
              </Button>
            </div>
          </form>
        )}

        {step === "account" && mode === "token" && (
          <form
            className="mt-2 flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              verifyToken();
            }}
          >
            <div className="flex flex-col gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{t("account.title")}</h1>
              <p className="text-muted-foreground text-sm leading-6">
                {fixedOwner
                  ? t("account.introOwner", { name: fixedOwner })
                  : t("account.intro")}
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="setup-token">{t("account.tokenLabel")}</Label>
              <Input
                id="setup-token"
                type="password"
                autoComplete="off"
                spellCheck={false}
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                aria-invalid={error === "tokenFormat" || error === "tokenInvalid" || undefined}
                aria-describedby="setup-token-help"
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              />
              <p id="setup-token-help" className="text-muted-foreground text-xs leading-5">
                {t.rich("account.tokenHelp", {
                  link: (c) => <ExternalLink href={LB_SETTINGS_URL}>{c}</ExternalLink>,
                })}
              </p>
            </div>
            {errorBox}
            <Button type="submit" size="lg" className="w-full pointer-coarse:h-11" disabled={pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden />}
              {pending ? t("account.verifying") : t("account.verify")}
            </Button>
          </form>
        )}

        {step === "preferences" && (
          <form
            className="mt-2 flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              finish();
            }}
          >
            <div className="flex flex-col gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{t("preferences.title")}</h1>
              {owner && (
                <p className="text-sm font-medium">
                  <Check className="mr-1 inline size-4 text-emerald-600" aria-hidden />
                  {t("account.verified", { name: owner })}
                </p>
              )}
              <p className="text-muted-foreground text-sm leading-6">{t("preferences.intro")}</p>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="setup-tz">{t("preferences.timezoneLabel")}</Label>
              <select
                id="setup-tz"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                disabled={envLocked.timezone}
                aria-describedby="setup-tz-help"
                className="border-input focus-visible:border-ring focus-visible:ring-ring/50 dark:bg-input/30 h-9 w-full min-w-0 rounded-lg border bg-transparent px-2 text-base outline-none focus-visible:ring-3 disabled:opacity-50 md:text-sm pointer-coarse:h-11"
              >
                {(zones.length ? zones : timezone ? [timezone] : []).map((z) => (
                  <option key={z} value={z}>
                    {z.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
              <p id="setup-tz-help" className="text-muted-foreground text-xs leading-5">
                {envLocked.timezone
                  ? t("preferences.fromEnv", { name: "DISPLAY_TIMEZONE" })
                  : t("preferences.timezoneHelp")}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="setup-locale">{t("preferences.localeLabel")}</Label>
              <select
                id="setup-locale"
                value={defaultLocale}
                onChange={(e) => setDefaultLocale(e.target.value)}
                disabled={envLocked.defaultLocale}
                aria-describedby="setup-locale-help"
                className="border-input focus-visible:border-ring focus-visible:ring-ring/50 dark:bg-input/30 h-9 w-full min-w-0 rounded-lg border bg-transparent px-2 text-base outline-none focus-visible:ring-3 disabled:opacity-50 md:text-sm pointer-coarse:h-11"
              >
                {LOCALES.map((l) => (
                  <option key={l} value={l}>
                    {new Intl.DisplayNames([l], { type: "language" }).of(l) ?? l}
                  </option>
                ))}
              </select>
              <p id="setup-locale-help" className="text-muted-foreground text-xs leading-5">
                {envLocked.defaultLocale
                  ? t("preferences.fromEnv", { name: "DEFAULT_LOCALE" })
                  : t("preferences.localeHelp")}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="setup-fanart">{t("preferences.fanartLabel")}</Label>
              <Input
                id="setup-fanart"
                autoComplete="off"
                spellCheck={false}
                value={fanartKey}
                onChange={(e) => setFanartKey(e.target.value)}
                disabled={envLocked.fanartKey}
                aria-invalid={error === "badFanartKey" || undefined}
                aria-describedby="setup-fanart-help"
              />
              <p id="setup-fanart-help" className="text-muted-foreground text-xs leading-5">
                {envLocked.fanartKey
                  ? t("preferences.fromEnv", { name: "FANART_API_KEY" })
                  : t.rich("preferences.fanartHelp", {
                      link: (c) => <ExternalLink href={FANART_URL}>{c}</ExternalLink>,
                    })}
              </p>
            </div>

            {errorBox}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              <Button
                type="button"
                variant="ghost"
                size="lg"
                className="pointer-coarse:h-11"
                onClick={() => goTo(mode === "metabrainz" ? "token" : "account")}
                disabled={pending}
              >
                {t("back")}
              </Button>
              <Button type="submit" size="lg" className="pointer-coarse:h-11" disabled={pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />}
                {pending ? t("finishing") : t("finish")}
              </Button>
            </div>
          </form>
        )}

        {step === "done" && (
          <div className="mt-2 flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{t("done.title")}</h1>
              <p className="text-muted-foreground text-sm leading-6">
                {t("done.intro", { name: owner ?? "" })}
              </p>
            </div>
            {/* Full navigation: the header and session must re-render with the new owner. */}
            <Button
              size="lg"
              className="w-full pointer-coarse:h-11"
              onClick={() => window.location.assign("/")}
            >
              {t("done.cta")}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
