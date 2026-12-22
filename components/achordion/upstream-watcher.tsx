"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { reasonOfStatus } from "@/lib/upstream-notice";
import { fetchUpstreamStatus, useUpstreamToasts } from "./upstream-details";

/** After a page has had time to make its own calls. */
const CHECK_DELAY_MS = 5_000;

/**
 * Tells the owner when ListenBrainz is failing behind their back: the
 * history sync, a card that quietly showed older data, a section that
 * isn't there. A few seconds after each page, it reads the status (the
 * server's memory, no call to ListenBrainz) and, when the latest call
 * failed, shows the notification with "See more". Visitors get nothing
 * from here: the page itself tells them what is missing.
 *
 * Renders nothing.
 */
export function UpstreamWatcher() {
  const { data: session } = useSession();
  const isOwner = !!session?.user?.isOwner;
  const pathname = usePathname();
  const toasts = useUpstreamToasts();

  useEffect(() => {
    if (!isOwner) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { listenbrainz, pending } = await fetchUpstreamStatus(controller.signal);
        if (controller.signal.aborted) return;
        if (pending?.some((p) => p.refused)) {
          toasts.keptRefused();
        } else if (listenbrainz.state === "down") {
          const reason = reasonOfStatus(listenbrainz);
          if (reason) toasts.problem(reason);
        } else if (listenbrainz.state === "ok") {
          toasts.recovered();
        }
      } catch {
        // A courtesy: it never adds an error of its own.
      }
    }, CHECK_DELAY_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [isOwner, pathname, toasts]);

  return null;
}
