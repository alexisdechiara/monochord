"use client";

import { useSyncExternalStore } from "react";

/**
 * "Install the app" from our own menu. Chrome, Edge and Samsung Internet
 * announce that the site can be installed with an event and let the page
 * open their dialog later. Safari and Firefox never fire it: the menu
 * item simply doesn't show there (they install from their own menu).
 */
interface InstallEvent extends Event {
  prompt(): Promise<unknown>;
}

let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
function setOffer(next: InstallEvent | null) {
  offer = next;
  for (const listener of listeners) listener();
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    // No banner over the page: the menu offers it instead.
    event.preventDefault();
    setOffer(event as InstallEvent);
  });
  window.addEventListener("appinstalled", () => setOffer(null));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Opens the browser's install dialog, or null when it can't be installed (or already is). */
export function useInstallApp(): (() => void) | null {
  const current = useSyncExternalStore(subscribe, () => offer, () => null);
  if (!current) return null;
  return () => {
    // The browser accepts one call per event; it sends another if the visitor declines.
    setOffer(null);
    void current.prompt().catch(() => {});
  };
}
