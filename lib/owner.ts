import "server-only";
import { auth } from "@/auth";
import { checkOwner, isOwnerName, type OwnerCheck } from "@/lib/owner-name";

export { ownerUsername } from "@/lib/owner-name";

/** The signed-in MusicBrainz username, or null for a visitor. */
export async function currentViewer(): Promise<string | null> {
  const session = await auth();
  return session?.user?.mbUsername ?? null;
}

/** True only when the signed-in user is `OWNER_USERNAME`. */
export async function isOwner(): Promise<boolean> {
  return isOwnerName(await currentViewer());
}

/**
 * Gate for every write. Call it first in each server action, before
 * reading the ListenBrainz token or touching any input:
 *
 *   const owner = await requireOwner();
 *   if (!owner.ok) return owner;
 */
export async function requireOwner(): Promise<OwnerCheck> {
  return checkOwner(await currentViewer());
}
