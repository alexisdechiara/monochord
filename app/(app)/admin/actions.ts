"use server";

import { revalidatePath } from "next/cache";

import { getDb } from "@/lib/db";
import { backupDatabase } from "@/lib/db/backup";
import { checkSettings } from "@/lib/instance-config-core";
import { isSetByEnv, saveInstanceConfig } from "@/lib/instance-config";
import { requestFullResync, syncHistory } from "@/lib/listen-history";
import { requireOwner } from "@/lib/owner";
import { completeTheme } from "@/lib/theme";
import { saveTheme } from "@/lib/theme-server";

/** Error codes, rendered through the `Admin.errors` messages. */
export type AdminErrorCode =
  | "notOwner"
  | "badTimezone"
  | "badLocale"
  | "badFanartKey"
  | "saveFailed"
  | "noDatabase"
  | "badTheme";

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

/** Empty the photo and cover caches: they are looked up again on the next view. */
export async function clearCachesAction(): Promise<AdminResult<number>> {
  const owner = await requireOwner();
  if (!owner.ok) return notOwner;
  const db = getDb();
  if (!db) return { ok: false, error: "noDatabase" };
  try {
    const removed = db.sqlite.prepare("DELETE FROM kv").run().changes;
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
