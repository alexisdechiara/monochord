import "server-only";

import { registerAiJob } from "../jobs";
import { albumMoodJob } from "./album-mood";
import { artistBioJob } from "./artist-bio";
import { discoveryWhyJob } from "./discovery-why";
import { listenerPortraitJob } from "./listener-portrait";

/** Plug every usage's background job into the scheduler (from `instrumentation.ts`). */
export function registerAiUsages(): void {
  registerAiJob("artistBio", artistBioJob);
  registerAiJob("albumMood", albumMoodJob);
  registerAiJob("discoveryWhy", discoveryWhyJob);
  registerAiJob("listenerPortrait", listenerPortraitJob);
}
