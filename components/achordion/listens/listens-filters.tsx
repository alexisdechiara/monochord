"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { FilterPills } from "@/components/achordion/filter-pills";
import { DEFAULT_PERIOD, LISTENS_PERIODS, type ListensPeriod } from "@/lib/listens-query";

/**
 * Period pills, text search and artist filter of /listens. Everything
 * lives in the URL (?period=&q=&artist=), so the server filters the
 * full history and a filtered view can be shared.
 */
export function ListensFilters({
  period,
  q,
  artist,
  artists,
}: {
  period: ListensPeriod;
  q: string;
  artist: string;
  artists: string[];
}) {
  const t = useTranslations("Listens.filters");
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
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
      <FilterPills
        param="period"
        active={period}
        defaultValue={DEFAULT_PERIOD}
        clearParams={["page"]}
        ariaLabel={t("periodLabel")}
        options={LISTENS_PERIODS.map((value) => ({ value, label: t(`period.${value}`) }))}
        className="self-start"
      />
      <form
        role="search"
        className="relative min-w-0 flex-1"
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
      <label className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground shrink-0">{t("artistLabel")}</span>
        <select
          value={artist}
          onChange={(e) => go({ artist: e.target.value })}
          className="border-border/60 bg-background focus-visible:ring-ring h-9 max-w-[60vw] min-w-0 rounded-lg border px-2 text-sm outline-none focus-visible:ring-2 lg:max-w-[16rem] pointer-coarse:h-11"
        >
          <option value="">{t("allArtists")}</option>
          {options.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
