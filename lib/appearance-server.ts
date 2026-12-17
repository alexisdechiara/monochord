import "server-only";

import { getSetting, setSetting } from "@/lib/settings";
import {
  APPEARANCE_SETTING,
  DEFAULT_APPEARANCE,
  ONBOARDING_SETTING,
  appearanceSchema,
  type Appearance,
} from "@/lib/appearance";
import { z } from "zod";

export function getAppearance(): Appearance {
  return getSetting(APPEARANCE_SETTING, appearanceSchema, DEFAULT_APPEARANCE);
}

export function saveAppearance(value: Appearance): boolean {
  return setSetting(APPEARANCE_SETTING, value);
}

export function onboardingDone(): boolean {
  return getSetting(ONBOARDING_SETTING, z.boolean(), false);
}

export function markOnboardingDone(): boolean {
  return setSetting(ONBOARDING_SETTING, true);
}
