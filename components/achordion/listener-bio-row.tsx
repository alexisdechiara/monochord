import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { getListenerBio } from "@/lib/listener-bio";
import { artistHref } from "@/lib/entity-links";

/**
 * Auto-generated listener bio row ("Currently spinning X, Y and Z."),
 * written by template in the visitor's language (no AI). Each artist
 * name links to its artist page.
 */
export async function ListenerBioRow({ name }: { name: string }) {
  const bio = await getListenerBio(name);
  if (!bio || bio.artists.length === 0) return null;
  const [t, format] = await Promise.all([getTranslations("Profile"), getFormatter()]);

  const links = bio.artists.map((a) => (
    <Link
      key={`${a.mbid ?? a.name}`}
      href={artistHref({ mbid: a.mbid, name: a.name })}
      className="text-foreground hover:underline underline-offset-4"
    >
      {a.name}
    </Link>
  ));

  return (
    <p className="text-muted-foreground mt-3 text-sm leading-6">
      {t.rich("currentlySpinning", {
        artists: () => format.list(links, { type: "conjunction" }),
      })}
    </p>
  );
}
