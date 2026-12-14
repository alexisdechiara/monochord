/**
 * The single ListenBrainz / MusicBrainz account Monochord shows.
 *
 * Read from `OWNER_USERNAME`, with a hard-coded fallback so a missing
 * env var can never point the site at somebody else. Client-safe (no
 * session access): the auth checks live in `lib/owner.ts`.
 */
export const OWNER_USERNAME_FALLBACK = "alexisdechiara";

export function ownerUsername(): string {
  const fromEnv = process.env.OWNER_USERNAME?.trim();
  return fromEnv || OWNER_USERNAME_FALLBACK;
}

/**
 * Whether a MusicBrainz username is the owner's. MusicBrainz usernames
 * are case-insensitive, so the comparison is too. Pure and client-safe.
 */
export function isOwnerName(
  name: string | null | undefined,
  owner: string = ownerUsername(),
): boolean {
  if (!name) return false;
  return name.trim().toLowerCase() === owner.trim().toLowerCase();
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
