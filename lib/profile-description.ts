import "server-only";

import { z } from "zod";

import { getSetting, setSetting } from "@/lib/settings";
import { PROFILE_DESCRIPTION_MAX } from "@/lib/ai/usages-core";
import { getUsageSettings, isAiConfigured } from "@/lib/ai";

/**
 * The owner's own profile description, shown under their name in the
 * profile header. Plain text written (or accepted from a draft) by the
 * owner in Admin › Instance; it reads the same for every visitor.
 */
const KEY = "profile.description";
const schema = z.object({ text: z.string().max(PROFILE_DESCRIPTION_MAX), lang: z.string() });
export type ProfileDescription = z.infer<typeof schema>;

export function getProfileDescription(): ProfileDescription | null {
  const value = getSetting<ProfileDescription | null>(KEY, schema, null);
  return value && value.text.trim() ? value : null;
}

export function saveProfileDescription(value: ProfileDescription | null): boolean {
  return setSetting(KEY, value && value.text.trim() ? value : undefined);
}

/** Whether "Write with AI" can work: a key is set and the usage is on. */
export function descriptionAiAvailable(): boolean {
  return isAiConfigured() && !!getUsageSettings("listenerPortrait")?.enabled;
}
