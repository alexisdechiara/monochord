"use client";

import { useRef } from "react";
import { Menu } from "lucide-react";

export function MobileMenu({ label, links }: { label: string; links: { href: string; label: string }[] }) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={ref} className="relative md:hidden">
      <summary
        className="text-foreground hover:bg-muted inline-flex size-10 cursor-pointer list-none items-center justify-center rounded-md"
        aria-label={label}
      >
        <Menu className="size-5" aria-hidden />
      </summary>
      <nav
        aria-label={label}
        className="border-border bg-background absolute right-0 z-50 mt-2 flex w-56 flex-col rounded-xl border p-2 shadow-lg"
      >
        {links.map((link) => (
          <a
            key={link.href}
            href={link.href}
            onClick={() => ref.current?.removeAttribute("open")}
            className="hover:bg-muted rounded-md px-3 py-3 text-sm"
          >
            {link.label}
          </a>
        ))}
      </nav>
    </details>
  );
}
