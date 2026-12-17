import { getTranslations } from "next-intl/server";
import { ownerUsername } from "@/lib/owner-name";

const linkClass = "hover:text-foreground underline-offset-4 hover:underline";

export async function SiteFooter() {
  const t = await getTranslations("Footer");
  const owner = ownerUsername();
  return (
    <footer className="border-border/60 mt-16 border-t">
      <div className="text-muted-foreground mx-auto flex max-w-(--page-max) flex-col gap-3 px-4 py-8 text-center text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6 sm:text-left">
        <p>
          {t.rich("builtOn", {
            lb: (chunks) => (
              <a href="https://listenbrainz.org" className={linkClass}>
                {chunks}
              </a>
            ),
            mb: (chunks) => (
              <a href="https://musicbrainz.org" className={linkClass}>
                {chunks}
              </a>
            ),
          })}
        </p>
        <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 sm:justify-end">
          <span>
            {t.rich("madeBy", {
              heart: () => (
                <span role="img" aria-label={t("love")}>
                  ❤️
                </span>
              ),
              link: (chunks) => (
                <a
                  href="https://alexisdechiara.fr"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={linkClass}
                >
                  {chunks}
                </a>
              ),
            })}
          </span>
          <span>
            {t.rich("fork", {
              link: (chunks) => (
                <a
                  href="https://github.com/jherskowitz/achordion"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={linkClass}
                >
                  {chunks}
                </a>
              ),
              profile: (chunks) =>
                owner ? (
                  <a
                    href={`https://achordion.xyz/user/${encodeURIComponent(owner)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={linkClass}
                  >
                    {chunks}
                  </a>
                ) : null,
            })}
          </span>
          <a
            href="https://github.com/alexisdechiara/monochord"
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
          >
            {t("source")}
          </a>
        </p>
      </div>
    </footer>
  );
}
