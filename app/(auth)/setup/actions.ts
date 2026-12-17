"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { AuthError } from "next-auth";
import { signIn } from "@/auth";
import { validateLbToken } from "@/lib/clients/listenbrainz";
import { checkSettings, looksLikeLbToken } from "@/lib/instance-config-core";
import {
  isInstanceConfigured,
  isSetByEnv,
  isSetupFinished,
  saveInstanceConfig,
} from "@/lib/instance-config";
import { currentViewer } from "@/lib/owner";
import { checkNewPassword, hashPassword } from "@/lib/password";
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
  | "signInFailed"
  | "passwordShort"
  | "passwordLong"
  | "passwordMismatch";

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
 * owner, someone signed in with MetaBrainz while there is no owner yet
 * (MetaBrainz proved the account name), or anyone holding a token
 * (checked against the owner when one is already named by
 * OWNER_USERNAME). With no owner at all, whoever finishes first becomes
 * the owner, like Ghost or Plausible.
 */
async function wizardGate(): Promise<{ ok: true; viewer: string | null } | { ok: false }> {
  if (isSetupFinished()) return { ok: false };
  const viewer = await currentViewer();
  const owner = expectedOwner();
  if (viewer && (!owner || isOwnerName(viewer, owner))) return { ok: true, viewer };
  return { ok: true, viewer: null };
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
  const owner = expectedOwner() || gate.viewer || "";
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
  password?: string;
  passwordConfirm?: string;
  timezone?: string;
  defaultLocale?: string;
  fanartKey?: string;
};

export type SetupResult = { ok: true; owner: string } | { ok: false; error: SetupErrorCode };

/**
 * Finish the wizard: check everything again, save it to DATA_DIR, sign
 * the owner in and start the first history sync.
 *
 * - The owner's name is proven either by their ListenBrainz token
 *   (validate-token says whose it is) or by a MetaBrainz sign-in done
 *   first. With OWNER_USERNAME set, it must be that account.
 * - The password is required unless ADMIN_PASSWORD is set; it is stored
 *   as a scrypt hash and is how the owner signs in afterwards.
 * - The token is optional after a MetaBrainz sign-in (it only enables
 *   loves and deletions) and must be the owner's.
 */
export async function completeSetupAction(input: SetupInput): Promise<SetupResult> {
  const settings = checkSettings(input ?? {});
  if (!settings.ok) return settings;
  const gate = await wizardGate();
  if (!gate.ok) return { ok: false, error: "alreadyConfigured" };

  const password = typeof input?.password === "string" ? input.password : "";
  const wantsPassword = !isSetByEnv("ADMIN_PASSWORD");
  if (wantsPassword) {
    const problem = checkNewPassword(password, typeof input?.passwordConfirm === "string" ? input.passwordConfirm : "");
    if (problem) return { ok: false, error: problem };
  }

  const token = typeof input?.token === "string" ? input.token.trim() : "";
  let owner = expectedOwner() || gate.viewer || "";
  if (token || !gate.viewer) {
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

  const passwordHash = wantsPassword ? hashPassword(password) : undefined;
  // Checked again right before the write, with no await in between: two
  // people finishing at the same moment can't both become the owner.
  if (isSetupFinished() || !isOwnerName(owner, expectedOwner() || owner)) {
    return { ok: false, error: "alreadyConfigured" };
  }
  try {
    saveInstanceConfig({
      owner,
      ...(token ? { lbToken: token } : {}),
      ...(passwordHash ? { passwordHash } : {}),
      ...settings.value,
      configuredAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn("[setup] couldn't save instance.json:", err);
    return { ok: false, error: "saveFailed" };
  }

  requestHistoryRefresh();
  revalidatePath("/", "layout");

  // Someone signed in with MetaBrainz is the owner as soon as the file
  // names them; anyone else signs in now.
  if (!gate.viewer) {
    try {
      if (wantsPassword) {
        await signIn("password", { username: owner, password, redirect: false });
      } else {
        await signIn("listenbrainz", { token, redirect: false });
      }
    } catch (err) {
      if (err instanceof AuthError) return { ok: false, error: "signInFailed" };
      throw err;
    }
  }
  return { ok: true, owner };
}
