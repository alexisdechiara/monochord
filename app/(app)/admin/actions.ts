"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { aiSettingsSchema, aiUsageSettingsSchema, usageDef, type AiTestOutcome } from "@/lib/ai/core";
import { runAi, saveAiSettings, saveUsageSettings } from "@/lib/ai";
import { cleanDescription } from "@/lib/ai/usages-core";
import { aiDescription, templateDescription } from "@/lib/ai/usages/profile-description";
import { saveProfileDescription } from "@/lib/profile-description";
import { defaultLocale } from "@/lib/i18n/config";
import { startAiJob, type StartJobResult } from "@/lib/ai/jobs";

import { getDb } from "@/lib/db";
import { backupDatabase } from "@/lib/db/backup";
import { checkSettings } from "@/lib/instance-config-core";
import { isSetByEnv, saveInstanceConfig } from "@/lib/instance-config";
import { clearImageCache } from "@/lib/image-cache";
import { getListenHistory, requestFullResync, syncHistory } from "@/lib/listen-history";
import { requireOwner } from "@/lib/owner";
import { followRuleSchema } from "@/lib/recent-releases-core";
import { refreshRecentReleases, saveFollowRule } from "@/lib/recent-releases";
import { completeTheme } from "@/lib/theme";
import { appearanceSchema } from "@/lib/appearance";
import { markOnboardingDone, saveAppearance } from "@/lib/appearance-server";
import { saveTheme } from "@/lib/theme-server";
import {
  LAYOUT_PAGES,
  globalLayoutSchema,
  pageLayoutSchema,
  resolveLayout,
  type LayoutPage,
} from "@/lib/page-layout";
import { saveGlobalLayout, savePageLayout } from "@/lib/page-layout-server";

/** Error codes, rendered through the `Admin.errors` messages. */
export type AdminErrorCode =
  | "notOwner"
  | "badTimezone"
  | "badLocale"
  | "badFanartKey"
  | "saveFailed"
  | "noDatabase"
  | "badTheme"
  | "badLayout"
  | "badAiSettings"
  | "badAiKey"
  | "badSetting";

export type AdminResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { value: T }))
  | { ok: false; error: AdminErrorCode };

const notOwner = { ok: false, error: "notOwner" } as const;

export type InstanceSettingsInput = {
  timezone?: string | null;
  defaultLocale?: string | null;
  /** Omitted: keep the current key. Empty or null: remove it. */
  fanartKey?: string | null;
};

/** Instance settings (same rules as the setup wizard). Env-set keys are left alone. */
export async function saveInstanceSettingsAction(
  input: InstanceSettingsInput,
): Promise<AdminResult> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  const checked = checkSettings(input ?? {});
  if (!checked.ok) return checked;
  const { timezone, defaultLocale, fanartKey } = checked.value;
  try {
    saveInstanceConfig({
      ...(isSetByEnv("DISPLAY_TIMEZONE") ? {} : { timezone }),
      ...(isSetByEnv("DEFAULT_LOCALE") ? {} : { defaultLocale }),
      ...(isSetByEnv("FANART_API_KEY") || input.fanartKey === undefined ? {} : { fanartKey }),
    });
  } catch (err) {
    console.warn("[admin] couldn't save the instance settings:", err);
    return { ok: false, error: "saveFailed" };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Fetch the newest listens now. */
export async function syncNowAction(): Promise<AdminResult> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  void syncHistory();
  return { ok: true };
}

/** Walk the whole history again (catches listens imported with old dates). */
export async function fullResyncAction(): Promise<AdminResult> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  await requestFullResync();
  revalidatePath("/admin/data");
  return { ok: true };
}

/** Take a backup of the database now. Returns its file name. */
export async function backupNowAction(): Promise<AdminResult<string>> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  const name = await backupDatabase();
  if (!name) return { ok: false, error: "noDatabase" };
  revalidatePath("/admin/data");
  return { ok: true, value: name };
}

/** Empty the photo and cover caches and their AVIF copies: all made again on the next views. */
export async function clearCachesAction(): Promise<AdminResult<number>> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  const db = getDb();
  if (!db) return { ok: false, error: "noDatabase" };
  try {
    const removed = db.sqlite.prepare("DELETE FROM kv").run().changes + (await clearImageCache());
    revalidatePath("/admin/data");
    return { ok: true, value: removed };
  } catch (err) {
    console.warn("[admin] couldn't clear the caches:", err);
    return { ok: false, error: "saveFailed" };
  }
}

/**
 * Apply a theme for every visitor. The input is checked again here
 * (only plain colours reach the page's <style>); `null` goes back to
 * Monochord's own look.
 */
export async function saveThemeAction(input: unknown): Promise<AdminResult> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  let theme = null;
  if (input !== null) {
    theme = completeTheme(input);
    if (!theme) return { ok: false, error: "badTheme" };
  }
  if (!saveTheme(theme)) return { ok: false, error: "noDatabase" };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Arrange a profile page's blocks; `null` restores Monochord's arrangement. */
export async function savePageLayoutAction(page: string, input: unknown): Promise<AdminResult> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  if (!(LAYOUT_PAGES as readonly string[]).includes(page)) return { ok: false, error: "badLayout" };
  let layout = null;
  if (input !== null) {
    const parsed = pageLayoutSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "badLayout" };
    layout = resolveLayout(page as LayoutPage, parsed.data);
  }
  if (!savePageLayout(page as LayoutPage, layout)) return { ok: false, error: "noDatabase" };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Site-wide width, spacing and tabs; `null` restores the defaults. */
export async function saveGlobalLayoutAction(input: unknown): Promise<AdminResult> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  let layout = null;
  if (input !== null) {
    const parsed = globalLayoutSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "badLayout" };
    layout = parsed.data;
  }
  if (!saveGlobalLayout(layout)) return { ok: false, error: "noDatabase" };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Adaptive colours on/off (see `lib/appearance.ts`). */
export async function saveAppearanceAction(input: unknown): Promise<AdminResult> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  const parsed = appearanceSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "badTheme" };
  if (!saveAppearance(parsed.data)) return { ok: false, error: "noDatabase" };
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Ends the first-run personalisation (theme, then layout), so the
 * welcome screen doesn't come back. The choices themselves are saved by
 * the theme, appearance and layout actions as the owner makes them.
 */
export async function finishOnboardingAction(): Promise<AdminResult> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  if (!markOnboardingDone()) return { ok: false, error: "noDatabase" };
  return { ok: true };
}

// ── Profile description (Admin › Instance) ─────────────────────────────

/** Saves the owner's description (empty clears it). Written in the site's language. */
export async function saveProfileDescriptionAction(text: unknown): Promise<AdminResult> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  if (typeof text !== "string") return { ok: false, error: "saveFailed" };
  const clean = cleanDescription(text);
  if (!saveProfileDescription(clean ? { text: clean, lang: defaultLocale() } : null)) {
    return { ok: false, error: "noDatabase" };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export type DescriptionDraftError = "notOwner" | "tooFewListens" | "budget" | "disabled" | "notConfigured" | "aiFailed";
export type DescriptionDraftResult = { ok: true; value: string } | { ok: false; error: DescriptionDraftError };

/**
 * A draft for the description box, in the site's language: `template`
 * is written from the history without AI, `ai` asks the model (usage
 * `listenerPortrait`). Nothing is saved; the owner edits, then saves.
 */
export async function draftProfileDescriptionAction(mode: unknown): Promise<DescriptionDraftResult> {
  const owner = await requireOwner();
  if (!owner.ok) return { ok: false, error: "notOwner" };
  const lang = defaultLocale();
  if (mode !== "ai") {
    const text = await templateDescription(lang);
    return text ? { ok: true, value: text } : { ok: false, error: "tooFewListens" };
  }
  const res = await aiDescription(lang);
  if (!res) return { ok: false, error: "tooFewListens" };
  if (res.status === "ok") return { ok: true, value: res.value };
  if (res.status === "budget") return { ok: false, error: "budget" };
  if (res.error === "disabled") return { ok: false, error: "disabled" };
  if (res.error === "noKey" || res.error === "noModel" || res.error === "noBaseUrl") {
    return { ok: false, error: "notConfigured" };
  }
  return { ok: false, error: "aiFailed" };
}

// ── Optional AI (/admin/ai) ────────────────────────────────────────────

/** Provider, base URL, default model, monthly caps. Values are checked again here. */
export async function saveAiSettingsAction(input: unknown): Promise<AdminResult> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  const parsed = aiSettingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "badAiSettings" };
  if (!saveAiSettings(parsed.data)) return { ok: false, error: "noDatabase" };
  revalidatePath("/admin/ai");
  return { ok: true };
}

/** The provider key, kept in instance.json (never in the database or the browser). `null` removes it. */
export async function saveAiKeyAction(key: string | null): Promise<AdminResult> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  if (isSetByEnv("AI_API_KEY")) return { ok: false, error: "saveFailed" };
  const value = typeof key === "string" ? key.trim() : "";
  if (value && !/^[\x21-\x7e]{8,300}$/.test(value)) return { ok: false, error: "badAiKey" };
  try {
    saveInstanceConfig({ aiKey: value || undefined });
  } catch (err) {
    console.warn("[admin] couldn't save the AI key:", err);
    return { ok: false, error: "saveFailed" };
  }
  revalidatePath("/admin/ai");
  return { ok: true };
}

/** One usage's switch, model, monthly cap, calls per run and frequency. */
export async function saveAiUsageAction(id: string, input: unknown): Promise<AdminResult> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  const def = usageDef(String(id));
  const parsed = aiUsageSettingsSchema.safeParse(input);
  if (!def || !parsed.success) return { ok: false, error: "badAiSettings" };
  const value = def.planned ? { ...parsed.data, enabled: false } : parsed.data;
  if (!saveUsageSettings(def.id, value)) return { ok: false, error: "noDatabase" };
  revalidatePath("/admin/ai");
  return { ok: true };
}

/** A tiny call to check the key and the model (logged as usage `test`, a few dozen tokens). */
export async function testAiAction(): Promise<AdminResult<AiTestOutcome>> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  const res = await runAi({
    usage: "test",
    promptVersion: 1,
    system: "You are a connection test. Answer with the JSON asked for, nothing else.",
    prompt: 'Return {"ok": true}.',
    schema: z.object({ ok: z.boolean() }),
  });
  revalidatePath("/admin/ai");
  if (res.status === "ok") return { ok: true, value: { status: "ok" } };
  if (res.status === "budget") return { ok: true, value: { status: "budget", reason: res.reason } };
  return { ok: true, value: { status: "error", error: res.error } };
}

/** Run a usage's background job now. */
export async function runAiJobAction(id: string): Promise<AdminResult<StartJobResult>> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  const result = startAiJob(String(id));
  revalidatePath("/admin/ai");
  return { ok: true, value: result };
}

/**
 * Which artists the new-releases card follows. Saving starts a fresh
 * lookup in the background (MusicBrainz, about a second per artist).
 */
export async function saveReleasesFollowAction(input: unknown): Promise<AdminResult> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  const parsed = followRuleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "badSetting" };
  if (!saveFollowRule(parsed.data)) return { ok: false, error: "noDatabase" };
  void getListenHistory()
    .then(({ listens }) => refreshRecentReleases(listens, true))
    .catch(() => {});
  revalidatePath("/admin/data");
  return { ok: true };
}
