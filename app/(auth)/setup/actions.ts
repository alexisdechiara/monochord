"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { AuthError } from "next-auth";
import { musicBrainzSignInEnabled, signIn } from "@/auth";
import { validateLbToken } from "@/lib/clients/listenbrainz";
import { checkSettings, looksLikeLbToken } from "@/lib/instance-config-core";
import {
  isInstanceConfigured,
  isSetByEnv,
  isSetupFinished,
  saveInstanceConfig,
} from "@/lib/instance-config";
import { requireOwner } from "@/lib/owner";
import { isOwnerName, ownerUsername } from "@/lib/owner-name";
import { checkRateLimit } from "@/lib/rate-limit";
import { requestHistoryRefresh } from "@/lib/listen-history";

/** Error codes, rendered through the `Setup.errors` messages. */
export type SetupErrorCode =
  | "alreadyConfigured"
  | "tokenFormat"
  | "tokenInvalid"
  | "tokenNotOwner"
  | "unreachable"
  | "rateLimited"
  | "badTimezone"
  | "badLocale"
  | "badFanartKey"
  | "saveFailed"
  | "signInFailed";

type TokenResult = { ok: true; userName: string } | { ok: false; error: SetupErrorCode };

/** Ask ListenBrainz whose token this is (rate-limited per IP). */
async function verifyToken(raw: string): Promise<TokenResult> {
  const token = raw.trim();
  if (!looksLikeLbToken(token)) return { ok: false, error: "tokenFormat" };
  const limit = await checkRateLimit("auth", { headers: await headers() });
  if (!limit.ok) return { ok: false, error: "rateLimited" };
  const check = await validateLbToken(token);
  if (check.status === "unreachable") return { ok: false, error: "unreachable" };
  if (check.status === "invalid") return { ok: false, error: "tokenInvalid" };
  return { ok: true, userName: check.userName };
}

/**
 * Who may use the wizard right now. Until it is finished: the signed-in
 * owner, or anyone holding a token (checked against the owner when one is
 * already named by OWNER_USERNAME). With no owner at all, whoever
 * finishes first becomes the owner, like Ghost or Plausible.
 */
async function wizardGate(): Promise<{ ok: true; signedIn: boolean } | { ok: false }> {
  if (isSetupFinished()) return { ok: false };
  const owner = await requireOwner();
  return { ok: true, signedIn: owner.ok };
}

/** The owner a token must belong to, or "" when the instance has none yet. */
function expectedOwner(): string {
  return isInstanceConfigured() ? ownerUsername() : "";
}

/** Token step: whose token is this, and may it be used here? */
export async function checkSetupTokenAction(token: string): Promise<TokenResult> {
  const gate = await wizardGate();
  if (!gate.ok) return { ok: false, error: "alreadyConfigured" };
  const res = await verifyToken(typeof token === "string" ? token : "");
  const owner = expectedOwner();
  if (res.ok && owner && !isOwnerName(res.userName, owner)) {
    return { ok: false, error: "tokenNotOwner" };
  }
  return res;
}

/** MetaBrainz mode, step 1: the redirect (only OWNER_USERNAME gets through). */
export async function signInWithMetaBrainzAction(): Promise<void> {
  await signIn("musicbrainz", { redirectTo: "/setup" });
}

export type SetupInput = {
  token?: string;
  timezone?: string;
  defaultLocale?: string;
  fanartKey?: string;
};

export type SetupResult = { ok: true; owner: string } | { ok: false; error: SetupErrorCode };

/**
 * Finish the wizard: check everything again, save it to DATA_DIR, sign
 * the owner in (token mode) and start the first history sync.
 *
 * - Token mode: the token is required; it names the owner, or must
 *   belong to OWNER_USERNAME when the environment sets it.
 * - MetaBrainz mode: the owner signed in first; the token is optional
 *   (it only enables loves and deletions) and must be theirs.
 */
export async function completeSetupAction(input: SetupInput): Promise<SetupResult> {
  const settings = checkSettings(input ?? {});
  if (!settings.ok) return settings;
  const gate = await wizardGate();
  if (!gate.ok) return { ok: false, error: "alreadyConfigured" };
  // With a MetaBrainz app configured, signing in through it comes first.
  if (!gate.signedIn && musicBrainzSignInEnabled()) {
    return { ok: false, error: "signInFailed" };
  }

  const token = typeof input?.token === "string" ? input.token.trim() : "";
  let owner = expectedOwner();
  if (token || !gate.signedIn) {
    const verified = await verifyToken(token);
    if (!verified.ok) return verified;
    if (owner && !isOwnerName(verified.userName, owner)) {
      return { ok: false, error: "tokenNotOwner" };
    }
    owner ||= verified.userName;
  }

  // A token set by the environment is the one used for writes: it must
  // belong to the account becoming the owner, or the owner's loves and
  // deletions would land on someone else's ListenBrainz account.
  if (isSetByEnv("LISTENBRAINZ_TOKEN") && !isSetByEnv("OWNER_USERNAME")) {
    const envToken = process.env.LISTENBRAINZ_TOKEN?.trim() ?? "";
    const check = await validateLbToken(envToken);
    if (check.status === "unreachable") return { ok: false, error: "unreachable" };
    if (check.status !== "valid" || !isOwnerName(check.userName, owner)) {
      return { ok: false, error: "tokenNotOwner" };
    }
  }

  // Checked again right before the write, with no await in between: two
  // people finishing at the same moment can't both become the owner.
  if (!isOwnerName(owner, expectedOwner() || owner)) {
    return { ok: false, error: "alreadyConfigured" };
  }
  try {
    saveInstanceConfig({
      owner,
      ...(token ? { lbToken: token } : {}),
      ...settings.value,
      configuredAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn("[setup] couldn't save instance.json:", err);
    return { ok: false, error: "saveFailed" };
  }

  requestHistoryRefresh();
  revalidatePath("/", "layout");

  if (!gate.signedIn) {
    try {
      await signIn("listenbrainz", { token, redirect: false });
    } catch (err) {
      if (err instanceof AuthError) return { ok: false, error: "signInFailed" };
      throw err;
    }
  }
  return { ok: true, owner };
}
