/**
 * Site-wide appearance options that aren't theme colours (pure, shared by
 * the server and the admin editor).
 */
import { z } from "zod";

export const APPEARANCE_SETTING = "appearance";
/** Set once the owner has seen (or skipped) the first-run personalisation screen. */
export const ONBOARDING_SETTING = "onboarding.done";

export const appearanceSchema = z.object({
  /**
   * Adaptive colours: on an artist's page, charts take the artist's own
   * colour (from their pictures) when one is known, else the primary.
   */
  adaptive: z.boolean(),
});
export type Appearance = z.infer<typeof appearanceSchema>;

export const DEFAULT_APPEARANCE: Appearance = { adaptive: true };

/**
 * Colour of the charts on an artist's page: the artist's own colour in
 * adaptive mode when there is one, otherwise the theme's primary.
 */
export function artistChartColor(adaptive: boolean, own: string | null | undefined): string {
  return adaptive && own ? own : "var(--primary)";
}
