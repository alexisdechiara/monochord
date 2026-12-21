"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * On phones the full profile header (description, chips, now playing) only
 * shows on the overview; the other tabs get a one-line `compact` header so
 * their content starts near the top of the screen. From `sm` up the full
 * header shows everywhere.
 */
export function ProfileHeroCollapse({ compact, children }: { compact: ReactNode; children: ReactNode }) {
  const overview = usePathname() === "/";
  if (overview) return <>{children}</>;
  return (
    <>
      <div className="max-sm:hidden">{children}</div>
      <div className="pb-3 sm:hidden">{compact}</div>
    </>
  );
}
