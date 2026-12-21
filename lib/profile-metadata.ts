import "server-only";

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ownerUsername } from "./owner-name";
import { ogImagePath, parseCardId, parsePeriod, SHARE_CARDS, type SharePage } from "./share";
import { nameParams } from "./i18n/elision";

/**
 * Open Graph / Twitter metadata of a profile page. A link copied from
 * a card (`?card=<id>&period=`) gets that card's preview image; any
 * other visit gets the page's. Page metadata replaces the layout's
 * `openGraph` object as a whole, so the title and description are
 * repeated here.
 */
export async function profileMetadata(
  page: SharePage,
  searchParams: { card?: string | string[]; period?: string | string[] },
  title?: string,
): Promise<Metadata> {
  const name = ownerUsername();
  const t = await getTranslations("Metadata");
  const ogTitle = title ? `${title} · ${t("profileTitle", { name })}` : t("profileTitle", { name });
  const description = t("profileDescription", nameParams("name", name));
  const card = parseCardId(searchParams.card);
  const image =
    card && SHARE_CARDS[card].page === page
      ? ogImagePath({ card, period: parsePeriod(searchParams.period) })
      : ogImagePath({ page });
  const images = [{ url: image, width: 1200, height: 630, alt: ogTitle }];
  return {
    ...(title ? { title } : {}),
    description,
    openGraph: { title: ogTitle, description, type: "profile", images },
    twitter: { card: "summary_large_image", title: ogTitle, description, images: [image] },
  };
}
