"use server";

import { requireOwner } from "@/lib/owner";
import { getListenHistory } from "@/lib/listen-history";
import { artistOptions } from "@/lib/listens-query";
import { getUsageSettings, isAiConfigured, runAi } from "@/lib/ai";
import type { AiErrorCode } from "@/lib/ai/core";
import {
  HISTORY_QUESTION_MAX,
  HISTORY_SEARCH_VERSION,
  historySearchParams,
  historySearchPrompt,
  historySearchSchema,
} from "@/lib/ai/usages-core";

/** Artists offered to the model, most played first. */
const ARTISTS_IN_PROMPT = 300;

export type AskHistoryResult =
  | { ok: true; params: Record<string, string> }
  | { ok: false; error: AiErrorCode | "budget" | "notOwner" | "signedOut" | "empty" };

/** Whether the owner's plain-words search is on (decides if the box shows). */
export async function historySearchAvailableAction(): Promise<boolean> {
  const owner = await requireOwner();
  if (!owner.ok) return false;
  return isAiConfigured() && !!getUsageSettings("historySearch")?.enabled;
}

/**
 * Usage 5: the owner asks about their history in plain words; the model
 * turns it into the page's own filters (period, artist, words), which
 * the client puts in the URL. Owner only: a visitor never triggers a call.
 */
export async function askHistoryAction(question: unknown): Promise<AskHistoryResult> {
  const owner = await requireOwner();
  if (!owner.ok) return { ok: false, error: owner.error === "signedOut" ? "signedOut" : "notOwner" };
  const q = typeof question === "string" ? question.trim().slice(0, HISTORY_QUESTION_MAX) : "";
  if (!q) return { ok: false, error: "empty" };
  const { listens } = await getListenHistory();
  const artists = artistOptions(listens, ARTISTS_IN_PROMPT);
  const res = await runAi({
    usage: "historySearch",
    promptVersion: HISTORY_SEARCH_VERSION,
    ...historySearchPrompt(q, artists),
    schema: historySearchSchema,
  });
  if (res.status === "budget") return { ok: false, error: "budget" };
  if (res.status === "error") return { ok: false, error: res.error };
  return { ok: true, params: historySearchParams(res.value, artists) };
}
