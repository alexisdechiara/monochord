"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Search, X } from "lucide-react";
import { artistHref, recordingHref, releaseGroupHref } from "@/lib/entity-links";
import { SEARCH_MAX, SEARCH_MIN, SEARCH_PAGES, matchPages } from "@/lib/artist-search";
import { cn } from "@/lib/utils";
import { OPEN_SEARCH_EVENT } from "./open-search";

interface Option {
  id: string;
  href: string;
  name: string;
  detail: string | null;
  group: Group;
}

type Group = "pages" | "mine" | "albums" | "tracks" | "catalog";
type Entry = { title: string; artist: string; mbid: string | null; count: number };

interface Results {
  q: string;
  options: Option[];
  catalogError: boolean;
  /** The catalog was skipped to spare the MusicBrainz queue. */
  catalogBusy?: boolean;
}

const DEBOUNCE_MS = 300;

/**
 * Header search (combobox, also Ctrl/⌘+K and "/"). Profile pages first
 * (matched locally from one letter), then the owner's own artists,
 * albums and tracks (from the cached history, with play counts), then
 * MusicBrainz artists. Arrow keys move, Enter opens, Escape closes. Below md it
 * folds into a search button that opens a full-width field under the
 * header.
 */
export function ArtistSearch() {
  const t = useTranslations("Search");
  const tabs = useTranslations("Tabs");
  const router = useRouter();
  const id = useId();
  const listId = `${id}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(-1);

  const query = q.replace(/\s+/g, " ").trim();
  const ready = query.length >= SEARCH_MIN;

  useEffect(() => {
    if (!ready) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search/artists?q=${encodeURIComponent(query)}`, {
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as {
          mine: Array<{ name: string; mbid: string | null; count: number }>;
          albums?: Entry[];
          tracks?: Entry[];
          catalog: Array<{ mbid: string; name: string; disambiguation: string | null; type: string | null; country: string | null }>;
          catalogError: boolean;
          catalogBusy?: boolean;
        };
        setResults({
          q: query,
          catalogError: data.catalogError,
          catalogBusy: !!data.catalogBusy,
          options: [
            ...data.mine.map((a, i) => ({
              id: `${id}-m${i}`,
              href: artistHref({ mbid: a.mbid, name: a.name }),
              name: a.name,
              detail: t("plays", { count: a.count }),
              group: "mine" as const,
            })),
            ...(data.albums ?? []).map((a, i) => ({
              id: `${id}-a${i}`,
              href: releaseGroupHref({ mbid: a.mbid, artist: a.artist, title: a.title }),
              name: a.title,
              detail: `${a.artist} · ${t("plays", { count: a.count })}`,
              group: "albums" as const,
            })),
            ...(data.tracks ?? []).map((a, i) => ({
              id: `${id}-t${i}`,
              href: recordingHref({ mbid: a.mbid, artist: a.artist, title: a.title }),
              name: a.title,
              detail: `${a.artist} · ${t("plays", { count: a.count })}`,
              group: "tracks" as const,
            })),
            ...data.catalog.map((a, i) => ({
              id: `${id}-c${i}`,
              href: artistHref({ mbid: a.mbid, name: a.name }),
              name: a.name,
              detail: [a.disambiguation, a.country].filter(Boolean).join(" · ") || null,
              group: "catalog" as const,
            })),
          ],
        });
        setActive(-1);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setResults({ q: query, options: [], catalogError: true });
        }
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [query, ready, id, t]);

  // Close when focus or a click leaves the search.
  useEffect(() => {
    function onDown(e: PointerEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setMobileOpen(false);
      }
    }
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  useEffect(() => {
    if (mobileOpen) inputRef.current?.focus();
  }, [mobileOpen]);

  // "/" focuses the search from anywhere, unless the visitor is typing;
  // Ctrl+K / Cmd+K works even from a field.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const commandK = e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
      if (!commandK) {
        if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
        const el = e.target as HTMLElement | null;
        if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      }
      e.preventDefault();
      show();
    }
    // Below md the field is hidden until asked for, then takes the focus.
    function show() {
      if (window.matchMedia("(min-width: 768px)").matches) inputRef.current?.focus();
      else setMobileOpen(true);
    }
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SEARCH_EVENT, show);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SEARCH_EVENT, show);
    };
  }, []);

  const shown = ready && results && results.q === query ? results : null;
  // Profile pages answer from the first letter, without a request.
  const pageOptions: Option[] = matchPages(
    SEARCH_PAGES.map((p) => ({
      ...p,
      names: p.key === "relations" ? [tabs("relations")] : [tabs(p.key), tabs(`short.${p.key}`)],
    })),
    query,
  ).map((p) => ({
    id: `${id}-p-${p.key}`,
    href: p.href,
    name: p.names[0],
    detail: null,
    group: "pages" as const,
  }));
  const options = [...pageOptions, ...(shown?.options ?? [])];
  const expanded = open && (ready || pageOptions.length > 0);

  function go(option: Option) {
    setOpen(false);
    setMobileOpen(false);
    setQ("");
    router.push(option.href);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (options.length ? (i + 1) % options.length : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (options.length ? (i <= 0 ? options.length - 1 : i - 1) : -1));
    } else if (e.key === "Enter") {
      const option = options[active] ?? options[0];
      if (option) {
        e.preventDefault();
        go(option);
      }
    } else if (e.key === "Escape") {
      if (open && ready) setOpen(false);
      else {
        setMobileOpen(false);
        setQ("");
      }
    }
  }

  const groups: Array<{ key: Group; label: string }> = [
    { key: "pages", label: t("pages") },
    { key: "mine", label: t("mine") },
    { key: "albums", label: t("albums") },
    { key: "tracks", label: t("tracks") },
    { key: "catalog", label: t("catalog") },
  ];

  return (
    <div ref={wrapRef} className="md:relative md:w-64 lg:w-72">
      <button
        type="button"
        aria-label={t("open")}
        aria-expanded={mobileOpen}
        onClick={() => setMobileOpen((v) => !v)}
        className="text-muted-foreground hover:text-foreground hover:bg-muted inline-grid size-8 place-items-center rounded-md pointer-coarse:size-11 md:hidden"
      >
        <Search className="size-4" aria-hidden />
      </button>
      <div
        className={cn(
          "bg-background border-border/60 absolute inset-x-0 top-full border-b p-3 md:static md:block md:border-0 md:bg-transparent md:p-0",
          mobileOpen ? "block" : "hidden",
        )}
      >
        <div className="relative">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" aria-hidden />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-label={t("label")}
            aria-keyshortcuts="/ Control+K Meta+K"
            aria-autocomplete="list"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-activedescendant={expanded && active >= 0 ? options[active]?.id : undefined}
            placeholder={t("placeholder")}
            value={q}
            maxLength={SEARCH_MAX}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            className="border-input bg-muted/40 focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-lg border pr-8 pl-8 text-base outline-none focus-visible:ring-3 md:text-sm pointer-coarse:h-11 [&::-webkit-search-cancel-button]:hidden"
          />
          {!q && (
            <kbd
              aria-hidden
              className="border-border text-muted-foreground pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded border px-1.5 font-mono text-xs leading-4 md:block pointer-coarse:hidden"
            >
              /
            </kbd>
          )}
          {q && (
            <button
              type="button"
              aria-label={t("clear")}
              onClick={() => {
                setQ("");
                inputRef.current?.focus();
              }}
              className="text-muted-foreground hover:text-foreground absolute top-1/2 right-1 grid size-7 -translate-y-1/2 place-items-center rounded-md pointer-coarse:size-9"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          )}
        </div>
        <div
          className={cn(
            "bg-popover text-popover-foreground ring-foreground/10 z-50 mt-2 max-h-[70vh] overflow-y-auto rounded-lg p-1 shadow-md ring-1 md:absolute md:inset-x-0 md:top-full",
            !expanded && "hidden",
          )}
        >
          <ul id={listId} role="listbox" aria-label={t("label")}>
            {groups.map((g) => {
              const items = options.filter((o) => o.group === g.key);
              if (items.length === 0) return null;
              return (
                <li key={g.key} role="presentation">
                  <p className="text-muted-foreground px-2 pt-2 pb-1 text-xs font-medium tracking-wide uppercase" aria-hidden>
                    {g.label}
                  </p>
                  <ul role="group" aria-label={g.label}>
                    {items.map((o) => {
                      const index = options.indexOf(o);
                      return (
                        <li
                          key={o.id}
                          id={o.id}
                          role="option"
                          aria-selected={index === active}
                          onPointerDown={(e) => e.preventDefault()}
                          onClick={() => go(o)}
                          onPointerMove={() => setActive(index)}
                          className={cn(
                            "flex min-h-9 cursor-default items-baseline gap-2 rounded-md px-2 py-1.5 text-sm pointer-coarse:min-h-11",
                            index === active && "bg-accent text-accent-foreground",
                          )}
                        >
                          <span className="min-w-0 truncate font-medium">{o.name}</span>
                          {o.detail && (
                            <span className="text-muted-foreground ml-auto shrink-0 truncate text-xs">{o.detail}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ul>
          {shown && options.length === 0 && !loading && (
            <p className="text-muted-foreground px-2 py-3 text-sm">{t("none")}</p>
          )}
          {ready && !shown && <p className="text-muted-foreground px-2 py-3 text-sm">{t("loading")}</p>}
          {shown?.catalogError && (
            <p className="text-muted-foreground px-2 py-2 text-xs">
              {t(shown.catalogBusy ? "catalogBusy" : "catalogError")}
            </p>
          )}
        </div>
        <p className="sr-only" aria-live="polite">
          {shown || pageOptions.length > 0 ? t("count", { count: options.length }) : ""}
        </p>
      </div>
    </div>
  );
}
