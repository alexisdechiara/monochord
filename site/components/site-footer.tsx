import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import {
  ACHORDION_URL,
  AUTHOR_URL,
  GITHUB_URL,
  LICENSE_URL,
  LISTENBRAINZ_URL,
  METABRAINZ_URL,
  MUSICBRAINZ_URL,
} from "@/lib/links";
import { MonochordMark } from "./wordmark-mark";

const LINK = "text-foreground underline decoration-current/30 underline-offset-4 hover:decoration-current";

function ext(href: string) {
  return function Ext(chunks: ReactNode) {
    return (
      <a href={href} className={LINK}>
        {chunks}
      </a>
    );
  };
}

export async function SiteFooter() {
  const t = await getTranslations("Footer");
  return (
    <footer className="border-border border-t">
      <div className="text-muted-foreground mx-auto flex max-w-6xl flex-col gap-8 px-5 py-12 text-sm sm:px-8 md:flex-row md:justify-between">
        <div className="space-y-3">
          <MonochordMark className="text-foreground h-5" />
          <p>
            {t.rich("madeBy", { author: ext(AUTHOR_URL) })}
          </p>
          <p>{t.rich("fork", { achordion: ext(ACHORDION_URL) })}</p>
          <p className="max-w-md">
            {t.rich("data", {
              lb: ext(LISTENBRAINZ_URL),
              mb: ext(MUSICBRAINZ_URL),
              meta: ext(METABRAINZ_URL),
            })}
          </p>
        </div>
        <ul className="flex flex-col gap-3 md:items-end">
          <li>
            <a href={GITHUB_URL} className={LINK}>
              {t("source")}
            </a>
          </li>
          <li>
            <a href={LICENSE_URL} className={LINK}>
              {t("license")}
            </a>
          </li>
        </ul>
      </div>
    </footer>
  );
}
