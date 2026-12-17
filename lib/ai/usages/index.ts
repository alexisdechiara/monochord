import "server-only";

import { registerAiJob } from "../jobs";
import { albumMoodJob } from "./album-mood";
import { artistBioJob } from "./artist-bio";
import { discoveryWhyJob } from "./discovery-why";

/**
 * Plug every usage's background job into the scheduler (from `instrumentation.ts`).
 * `historySearch` and `listenerPortrait` have none: they run on the
 * owner's click.
 */
export function registerAiUsages(): void {
  registerAiJob("artistBio", artistBioJob);
  registerAiJob("albumMood", albumMoodJob);
  registerAiJob("discoveryWhy", discoveryWhyJob);
}
