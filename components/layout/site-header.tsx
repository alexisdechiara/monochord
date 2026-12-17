"use client";

import { ArrowUpRight, Ellipsis, LogOut, Settings2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { Wordmark } from "./wordmark";
import { ThemeToggle } from "./theme-toggle";
import { ArtistSearch } from "./artist-search";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";


/**
 * Sitewide top header: text wordmark, external links, theme toggle and
 * the owner's sign-in state.
 *
 * Client component on purpose: reading the session with `useSession()`
 * after hydration keeps the server render free of auth state.
 */
export function SiteHeader({ owner }: { owner: string }) {
  const t = useTranslations("Header");
  const router = useRouter();
  const { data: session, status } = useSession();
  const username = session?.user?.mbUsername;
  const showAuthed = status === "authenticated" && !!username;
  const achordionUrl = `https://achordion.xyz/user/${encodeURIComponent(owner)}`;

  return (
    <header className="border-border/60 bg-background/80 supports-[backdrop-filter]:bg-background/60 sticky top-0 z-40 w-full border-b backdrop-blur">
      <div className="mx-auto flex h-14 max-w-(--page-max) items-center gap-2 px-4 sm:gap-4 sm:px-6">
        <Wordmark owner={owner} />
        <div className="ml-auto md:mx-auto">
          <ArtistSearch />
        </div>
        <nav
          aria-label={t("home")}
          className="hidden items-center gap-1 md:flex"
        >
          <a
            href="https://listenbrainz.org"
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("externalLink", { label: t("listenbrainz") })}
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 rounded-md px-2 py-1.5 text-sm transition-colors"
          >
            {t("listenbrainz")}
            <ArrowUpRight aria-hidden className="size-3.5" />
          </a>
          <a
            href={achordionUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("externalLink", { label: t("viewOnAchordion") })}
            className="border-border hover:bg-muted inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-sm font-medium transition-colors"
          >
            {t("viewOnAchordion")}
            <ArrowUpRight aria-hidden className="size-3.5" />
          </a>
        </nav>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2 md:ml-2">
          {/* Below md the two external links fold into a menu. */}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("elsewhere")}
                  className="pointer-coarse:size-11 md:hidden"
                >
                  <Ellipsis className="size-4" aria-hidden />
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem
                className="pointer-coarse:min-h-11"
                render={<a href="https://listenbrainz.org" target="_blank" rel="noopener noreferrer" />}
              >
                {t("listenbrainz")}
                <ArrowUpRight aria-hidden className="ml-auto" />
              </DropdownMenuItem>
              <DropdownMenuItem
                className="pointer-coarse:min-h-11"
                render={<a href={achordionUrl} target="_blank" rel="noopener noreferrer" />}
              >
                {t("viewOnAchordion")}
                <ArrowUpRight aria-hidden className="ml-auto" />
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ThemeToggle />
          {showAuthed ? (
            <>
              {session?.user?.isOwner ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => router.push("/admin")}
                  aria-label={t("admin")}
                  className="pointer-coarse:size-11"
                >
                  <Settings2 aria-hidden className="size-4" />
                </Button>
              ) : null}
              <span className="text-muted-foreground hidden max-w-[220px] truncate text-sm sm:inline">
                {t("signedInAs", { name: username })}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void signOut({ redirectTo: "/" })}
                aria-label={t("signOut")}
                className="pointer-coarse:min-h-11"
              >
                <LogOut aria-hidden className="size-4 sm:hidden" />
                <span className="hidden sm:inline">{t("signOut")}</span>
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="outline"
              // /login offers whichever sign-in this instance has
              // (MetaBrainz or a pasted ListenBrainz token).
              onClick={() => router.push("/login")}
              className="pointer-coarse:min-h-11"
            >
              {t("signIn")}
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
