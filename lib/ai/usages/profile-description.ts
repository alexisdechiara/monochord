import "server-only";

import { getFormatter, getTranslations } from "next-intl/server";

import { getListenHistory } from "@/lib/listen-history";
import { listenerPortrait } from "@/lib/listener-portrait";
import { displayTimeZone } from "@/lib/display-timezone";
import { ownerUsername } from "@/lib/owner-name";

import { runAi, type AiResult } from "../index";
import { cleanDescription, PORTRAIT_VERSION, portraitInput, portraitPrompt, portraitSchema, type PortraitInput } from "../usages-core";

/**
 * Drafts of the owner's profile description, offered in Admin ›
 * Instance for the owner to edit before saving. Two ways, both on the
 * owner's click only:
 *   - `templateDescription`: written from the history by template, no AI;
 *   - `aiDescription`: usage 9 (`listenerPortrait`), one call, never cached.
 */
async function input(): Promise<PortraitInput | null> {
  const history = await getListenHistory();
  const nowTs = Math.floor(Date.now() / 1000);
  const portrait = listenerPortrait(history.listens, nowTs, displayTimeZone(), history.status.complete);
  return portraitInput(ownerUsername(), history.listens, nowTs, {
    archetypes: portrait.archetypes.map((a) => a.id),
  });
}

/** Null when the history is too short to say anything (under 50 listens in 12 months). */
export async function templateDescription(lang: string): Promise<string | null> {
  const data = await input();
  if (!data) return null;
  const [t, format] = await Promise.all([
    getTranslations({ locale: lang, namespace: "Admin.profile.template" }),
    getFormatter({ locale: lang }),
  ]);
  const list = (items: string[]) => format.list(items, { type: "conjunction" });
  const top = data.artists12m.slice(0, 3);
  const recent = data.recentArtists.filter((a) => !top.includes(a)).slice(0, 2);
  const albums = data.albums12m.slice(0, 2);
  const parts = [t("top", { artists: list(top) })];
  if (recent.length) parts.push(t("recent", { artists: list(recent), count: recent.length }));
  if (albums.length) parts.push(t("albums", { albums: list(albums) }));
  return cleanDescription(parts.join(" "));
}

export async function aiDescription(lang: string): Promise<AiResult<string> | null> {
  const data = await input();
  if (!data) return null;
  const res = await runAi({
    usage: "listenerPortrait",
    promptVersion: PORTRAIT_VERSION,
    ...portraitPrompt(data, lang),
    schema: portraitSchema,
  });
  return res.status === "ok" ? { ...res, value: cleanDescription(res.value.text) } : res;
}
