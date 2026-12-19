import { getLocale, getTranslations } from "next-intl/server";
import { LOCALES } from "@/i18n/routing";
import { GITHUB_URL } from "@/lib/links";
import { MonochordMark } from "./wordmark-mark";
import { GithubIcon } from "./github-icon";
import { MobileMenu } from "./mobile-menu";

const LANGUAGE_NAMES: Record<string, string> = { en: "English", fr: "Français" };

export async function SiteHeader() {
  const t = await getTranslations("Nav");
  const locale = await getLocale();
  const links = [
    { href: "#features", label: t("features") },
    { href: "#data", label: t("data") },
    { href: "#install", label: t("install") },
    { href: "#faq", label: t("faq") },
  ];
  const others = LOCALES.filter((l) => l !== locale);

  return (
    <header className="border-border/60 bg-background/80 sticky top-0 z-40 border-b backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-5 sm:px-8">
        <a href={`/${locale}/`} className="text-foreground shrink-0" aria-label="Monochord">
          <MonochordMark className="h-5 sm:h-6" />
        </a>

        <nav aria-label={t("menu")} className="hidden flex-1 items-center gap-1 md:flex">
          {links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-muted-foreground hover:text-foreground rounded-md px-3 py-2 text-sm transition-colors"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1 md:ml-0">
          {others.map((l) => (
            <a
              key={l}
              href={`/${l}/`}
              hrefLang={l}
              lang={l}
              className="text-muted-foreground hover:text-foreground rounded-md px-3 py-2 text-sm font-medium uppercase transition-colors"
              aria-label={`${t("language")}: ${LANGUAGE_NAMES[l]}`}
            >
              {l}
            </a>
          ))}
          <a
            href={GITHUB_URL}
            className="text-muted-foreground hover:text-foreground inline-flex size-10 items-center justify-center rounded-md transition-colors"
            aria-label={t("github")}
          >
            <GithubIcon className="size-5" />
          </a>

          <MobileMenu label={t("menu")} links={links} />
        </div>
      </div>
    </header>
  );
}
