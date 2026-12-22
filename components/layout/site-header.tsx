"use client";

import { ArrowUpRight, Download, Ellipsis, LogOut, Settings2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { MONOCHORD_SITE_URL } from "@/lib/project-links";
import { Wordmark } from "./wordmark";
import { ThemeToggle } from "./theme-toggle";
import { ArtistSearch } from "./artist-search";
import { useInstallApp } from "./install-app";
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
  const install = useInstallApp();
  const showAuthed = status === "authenticated" && !!username;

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
            href={MONOCHORD_SITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("externalLink", { label: t("showcase") })}
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 rounded-md px-2 py-1.5 text-sm whitespace-nowrap transition-colors"
          >
            {t("showcase")}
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
                render={<a href={MONOCHORD_SITE_URL} target="_blank" rel="noopener noreferrer" />}
              >
                {t("showcase")}
                <ArrowUpRight aria-hidden className="ml-auto" />
              </DropdownMenuItem>
              {install ? (
                <DropdownMenuItem className="pointer-coarse:min-h-11" onClick={install}>
                  {t("install")}
                  <Download aria-hidden className="ml-auto" />
                </DropdownMenuItem>
              ) : null}
              {showAuthed ? (
                <DropdownMenuItem
                  className="pointer-coarse:min-h-11 sm:hidden"
                  onClick={() => void signOut({ redirectTo: "/" })}
                >
                  {t("signOut")}
                  <LogOut aria-hidden className="ml-auto" />
                </DropdownMenuItem>
              ) : null}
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
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void signOut({ redirectTo: "/" })}
                // Below sm it moves into the menu: five 44px buttons
                // don't fit next to the wordmark on a phone.
                className="hidden sm:inline-flex pointer-coarse:min-h-11"
              >
                {t("signOut")}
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
