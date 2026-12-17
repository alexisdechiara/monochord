import "server-only";

import type { ComponentProps } from "react";
import { cachedArtistImageByMbid, cachedArtistImageByName } from "@/lib/artist-image";
import { LazyArtistAvatar } from "./lazy-artist-avatar";

/**
 * `<LazyArtistAvatar>` with the photo read from the volume cache on the
 * server. A known photo (or a known miss) is passed down, so the browser
 * skips the `/api/artist-image` round-trip; only artists never resolved
 * fall back to the client-side lookup. Reads the database only, never an
 * upstream API, so it stays cheap in long lists.
 */
export async function CachedArtistAvatar(
  props: Omit<ComponentProps<typeof LazyArtistAvatar>, "initialUrl">,
) {
  let initialUrl: string | null | undefined;
  try {
    initialUrl = props.mbid
      ? await cachedArtistImageByMbid(props.mbid)
      : props.name
        ? await cachedArtistImageByName(props.name)
        : undefined;
  } catch {
    initialUrl = undefined;
  }
  return <LazyArtistAvatar {...props} initialUrl={initialUrl} />;
}
