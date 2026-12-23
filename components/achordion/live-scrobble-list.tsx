"use client";

import type { Listen } from "@/lib/clients/listenbrainz";
import { ScrobbleListWithActions } from "./scrobble-list-with-actions";
import { useRecentListens } from "./use-recent-listens";

/**
 * Recent listens that update as new ones arrive (`useRecentListens`),
 * with the same owner controls as `/listens`.
 */
export function LiveScrobbleList({
  username,
  initialListens,
  limit,
  bare,
}: {
  username: string;
  initialListens: Listen[];
  /** Show at most this many rows (the poll route returns more). */
  limit?: number;
  bare?: boolean;
}) {
  const listens = useRecentListens(username, initialListens, limit);
  return <ScrobbleListWithActions username={username} listens={listens} bare={bare} />;
}
