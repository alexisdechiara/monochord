import "server-only";

import { getListenHistory } from "@/lib/listen-history";
import { listenerPortrait } from "@/lib/listener-portrait";
import { displayTimeZone } from "@/lib/display-timezone";
import { ownerUsername } from "@/lib/owner-name";

import { runAi } from "../index";
import type { AiJobContext, AiJobOutcome } from "../jobs";
import { readAiResult, writeAiResult } from "../results";
import { PORTRAIT_VERSION, portraitInput, portraitPrompt, portraitSchema, plainText, storedPortraitSchema, type StoredPortrait } from "../usages-core";

/**
 * Usage 9: a short written portrait of the owner as a listener, redone
 * each month, shown in the profile header (`aiPortrait`).
 */
const KEY = "listenerPortrait:current";

export async function aiPortrait(): Promise<StoredPortrait | null> {
  return readAiResult(KEY, storedPortraitSchema);
}

export async function listenerPortraitJob({ maxCalls }: AiJobContext): Promise<AiJobOutcome> {
  if (maxCalls < 1) return { calls: 0 };
  const history = await getListenHistory();
  const nowTs = Math.floor(Date.now() / 1000);
  const portrait = listenerPortrait(history.listens, nowTs, displayTimeZone(), history.status.complete);
  const input = portraitInput(ownerUsername(), history.listens, nowTs, {
    archetypes: portrait.archetypes.map((a) => a.id),
  });
  if (!input) return { calls: 0 };
  const res = await runAi({
    usage: "listenerPortrait",
    promptVersion: PORTRAIT_VERSION,
    ...portraitPrompt(input),
    schema: portraitSchema,
  });
  if (res.status !== "ok") return { calls: 1, stopped: true };
  await writeAiResult(KEY, { en: plainText(res.value.en, 900), fr: plainText(res.value.fr, 900), at: Date.now() });
  return { calls: 1 };
}
