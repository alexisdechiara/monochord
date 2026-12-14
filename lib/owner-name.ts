/**
 * The single ListenBrainz / MusicBrainz account Monochord shows.
 *
 * Read from `OWNER_USERNAME`, which the setup wizard fills from
 * `DATA_DIR/instance.json` when the environment doesn't set it (see
 * `lib/instance-config.ts`). Empty until the instance is set up: there
 * is no fallback account, so a fresh instance never points at somebody
 * else. Client-safe (no session or file access): the auth checks live
 * in `lib/owner.ts`.
 */
export function ownerUsername(): string {
  return process.env.OWNER_USERNAME?.trim() ?? "";
}

/**
 * Whether a MusicBrainz username is the owner's. MusicBrainz usernames
 * are case-insensitive, so the comparison is too. Pure and client-safe.
 */
export function isOwnerName(
  name: string | null | undefined,
  owner: string | null | undefined = ownerUsername(),
): boolean {
  const o = owner?.trim().toLowerCase();
  if (!name || !o) return false;
  return name.trim().toLowerCase() === o;
}

export type OwnerCheck =
  | { ok: true; owner: string }
  | { ok: false; error: "signedOut" | "notOwner" };

/** The decision behind `requireOwner()`, kept pure so it can be tested. */
export function checkOwner(
  viewer: string | null | undefined,
  owner: string = ownerUsername(),
): OwnerCheck {
  if (!viewer) return { ok: false, error: "signedOut" };
  if (!isOwnerName(viewer, owner)) return { ok: false, error: "notOwner" };
  return { ok: true, owner };
}
