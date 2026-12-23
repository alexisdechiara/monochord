import { getTranslations } from "next-intl/server";
import { ownerUsername } from "@/lib/owner-name";
import { ACHORDION_URL, MONOCHORD_SITE_URL, MONOCHORD_SOURCE_URL } from "@/lib/project-links";

const linkClass = "hover:text-foreground underline-offset-4 hover:underline";
const navClass = "hover:text-foreground inline-flex min-h-8 items-center pointer-coarse:min-h-11";

/**
 * Footer laid out like Achordion's: credits on the left, links on the
 * right. Below 640 px it stacks, centred, and the links form a
 * two-column grid so each one keeps a comfortable tap target.
 */
export async function SiteFooter() {
  const t = await getTranslations("Footer");
  const owner = ownerUsername();
  const external = { target: "_blank", rel: "noopener noreferrer" } as const;
  return (
    <footer className="border-border/60 mt-16 border-t pb-(--bottom-nav)">
      <div className="text-muted-foreground mx-auto flex max-w-(--page-max) flex-col gap-3 px-4 py-8 text-center text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6 sm:text-left">
        <p>
          <span className="block sm:inline">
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
          </span>{" "}
          <span className="block sm:inline">
            {t.rich("madeBy", {
              heart: () => (
                <span role="img" aria-label={t("love")}>
                  ❤️
                </span>
              ),
              link: (chunks) => (
                <a href="https://alexisdechiara.fr" {...external} className={linkClass}>
                  {chunks}
                </a>
              ),
            })}
          </span>
        </p>
        <nav
          aria-label={t("navLabel")}
          className="grid grid-cols-2 justify-items-center gap-x-6 gap-y-1 sm:flex sm:shrink-0 sm:items-center sm:justify-end sm:gap-4"
        >
          <a href={MONOCHORD_SITE_URL} {...external} className={navClass}>
            {t("site")}
          </a>
          <a href={ACHORDION_URL} {...external} className={navClass}>
            {t("achordion")}
          </a>
          {owner ? (
            <a
              href={`https://achordion.xyz/user/${encodeURIComponent(owner)}`}
              {...external}
              className={navClass}
            >
              {t("achordionProfile")}
            </a>
          ) : null}
          <a href={MONOCHORD_SOURCE_URL} {...external} className={navClass}>
            {t("source")}
          </a>
        </nav>
      </div>
    </footer>
  );
}
