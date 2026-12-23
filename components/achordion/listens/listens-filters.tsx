"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

const SELECT =
  "border-border/60 bg-background focus-visible:ring-ring h-9 min-w-0 flex-1 rounded-lg border px-2 text-sm outline-none focus-visible:ring-2 sm:flex-none pointer-coarse:h-11";

/**
 * Text search, artist and month filters of /listens.
 * Everything lives in the URL (?q=&artist=&month=), so the server
 * filters the full history and a filtered view can be shared. The month
 * menu is for narrow screens: wide ones have the month column.
 */
export function ListensFilters({
  q,
  artist,
  artists,
  month,
  months,
}: {
  q: string;
  artist: string;
  artists: string[];
  month: string;
  months: Array<{ value: string; label: string }>;
}) {
  const t = useTranslations("Listens.filters");
  const tMonths = useTranslations("Listens.months");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [text, setText] = useState(q);

  function go(changes: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    next.delete("page");
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const qs = next.toString();
    router.push(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
  }

  // Keep the current artist selectable even when it falls out of the top list.
  const options = artist && !artists.includes(artist) ? [artist, ...artists] : artists;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <form
        role="search"
        className="relative w-full min-w-0 sm:w-auto sm:flex-1"
        onSubmit={(e) => {
          e.preventDefault();
          go({ q: text.trim() });
        }}
      >
        <Search
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          aria-hidden
        />
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchPlaceholder")}
          className="border-border/60 bg-background focus-visible:ring-ring h-9 w-full rounded-lg border pr-9 pl-9 text-sm outline-none focus-visible:ring-2 pointer-coarse:h-11"
        />
        {q && (
          <button
            type="button"
            onClick={() => {
              setText("");
              go({ q: "" });
            }}
            aria-label={t("clearSearch")}
            className="text-muted-foreground hover:text-foreground absolute top-1/2 right-1 flex size-7 -translate-y-1/2 items-center justify-center rounded-md pointer-coarse:size-9"
          >
            <X className="size-4" aria-hidden />
          </button>
        )}
      </form>
      <select
        aria-label={t("artistLabel")}
        value={artist}
        onChange={(e) => go({ artist: e.target.value })}
        className={cn(SELECT, "sm:max-w-[14rem]")}
      >
        <option value="">{t("allArtists")}</option>
        {options.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      <select
        aria-label={tMonths("title")}
        value={month}
        onChange={(e) => go({ month: e.target.value, period: "" })}
        className={cn(SELECT, "lg:hidden")}
      >
        <option value="">{tMonths("all")}</option>
        {months.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </select>
    </div>
  );
}
