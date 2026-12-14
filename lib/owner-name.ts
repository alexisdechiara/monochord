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
