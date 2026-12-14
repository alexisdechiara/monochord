"use client";

import { useQuery } from "@tanstack/react-query";
import {
  EntityHeaderStats,
  EntityHeaderStatsSkeleton,
} from "./entity-header-stats";

/**
 * Client island for an entity's header listens/listeners counts,
 * shared by the release-group, artist and recording pages. Fetching
 * post-hydration from a cacheable per-entity endpoint keeps the slow
 * ListenBrainz stats call off the page render path.
 */

interface ListenersPayload {
  totalListens: number | null;
  totalListeners: number | null;
}

function useListenerStats(endpoint: string) {
  return useQuery<ListenersPayload>({
    queryKey: ["entity-listeners", endpoint],
    queryFn: async () => {
      const r = await fetch(endpoint, { credentials: "same-origin" });
      if (!r.ok) throw new Error(`listeners ${r.status}`);
      return r.json();
    },
    // Listener stats shift slowly + the endpoints are edge-cached;
    // once loaded, treat as good for the session.
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
}

/** Header listens/listeners counts. Skeleton while loading; renders
 *  nothing if the entity has no stats. */
export function EntityHeaderListenerStats({ endpoint }: { endpoint: string }) {
  const { data, isLoading, error } = useListenerStats(endpoint);
  if (isLoading) return <EntityHeaderStatsSkeleton />;
  if (error || !data) return null;
  return (
    <EntityHeaderStats
      totalListens={data.totalListens ?? undefined}
      totalListeners={data.totalListeners ?? undefined}
    />
  );
}
