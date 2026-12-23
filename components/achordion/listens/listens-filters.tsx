"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { FilterPills } from "@/components/achordion/filter-pills";
import { LISTENS_VIEWS, PERIOD_BUTTONS, type ListensPeriod, type ListensView } from "@/lib/listens-query";
import { cn } from "@/lib/utils";

const SELECT =
  "border-border/60 bg-background focus-visible:ring-ring h-9 min-w-0 flex-1 rounded-lg border px-2 text-sm outline-none focus-visible:ring-2 max-sm:basis-[45%] sm:max-w-40 sm:flex-none pointer-coarse:h-11";
/** As tall as the fields beside them. */
const PILLS = "h-9 shrink-0 pointer-coarse:h-11 [&>button]:pointer-coarse:h-9";

/** MusicBrainz genres are lower case. */
const genreName = (genre: string) => genre.charAt(0).toUpperCase() + genre.slice(1);

/** Keep the current value selectable even when it falls out of the top list. */
const withCurrent = (current: string, list: string[]) =>
  current && !list.includes(current) ? [current, ...list] : list;

/**
 * Every filter of /listens on one line: text, period, genre, artist,
 * month, and sessions or plain list. Everything lives in the URL
 * (?q=&period=&genre=&artist=&month=&view=), so the server filters the
 * full history and a filtered view can be shared. The month menu is for
 * narrow screens: wide ones have the month column.
 */
export function ListensFilters({
  q,
  artist,
  artists,
  genre,
  genres,
  period,
  view,
  month,
  months,
}: {
  q: string;
  artist: string;
  artists: string[];
  genre: string;
  /** Empty while no artist's genres are known: no menu then. */
  genres: string[];
  /** Null when a month is chosen instead. */
  period: ListensPeriod | null;
  /** Null for search results, always a plain list. */
  view: ListensView | null;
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

  const genreChoices = withCurrent(genre, genres);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <form
        role="search"
        className="relative w-full min-w-0 sm:w-auto sm:min-w-56 sm:flex-1"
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
      <FilterPills
        param="period"
        active={period}
        defaultValue="all"
        clearParams={["page", "month"]}
        ariaLabel={t("periodLabel")}
        options={PERIOD_BUTTONS.map((value) => ({ value, label: t(`period.${value}`) }))}
        className={cn(PILLS, "max-sm:w-full [&>button]:max-sm:flex-1")}
      />
      {genreChoices.length > 0 && (
        <select
          aria-label={t("genreLabel")}
          value={genre}
          onChange={(e) => go({ genre: e.target.value })}
          className={SELECT}
        >
          <option value="">{t("allGenres")}</option>
          {genreChoices.map((name) => (
            <option key={name} value={name}>
              {genreName(name)}
            </option>
          ))}
        </select>
      )}
      <select
        aria-label={t("artistLabel")}
        value={artist}
        onChange={(e) => go({ artist: e.target.value })}
        className={SELECT}
      >
        <option value="">{t("allArtists")}</option>
        {withCurrent(artist, artists).map((name) => (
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
      {view && (
        <FilterPills
          param="view"
          active={view}
          defaultValue="sessions"
          clearParams={["page"]}
          ariaLabel={t("viewLabel")}
          options={LISTENS_VIEWS.map((value) => ({ value, label: t(`view.${value}`) }))}
          className={cn(PILLS, "ml-auto")}
        />
      )}
    </div>
  );
}
