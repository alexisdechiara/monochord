import Link from "next/link";
import { useTranslations } from "next-intl";
import { artistHref } from "@/lib/entity-links";
import type { CreditGroup } from "@/lib/mb-credits";

/**
 * Who made a recording or an album (composers, producers, musicians…),
 * from MusicBrainz relations (lib/mb-credits.ts). Renders nothing
 * without credits.
 */
export function CreditsList({ groups }: { groups: CreditGroup[] }) {
  const t = useTranslations("Entity");
  if (groups.length === 0) return null;
  return (
    <section>
      <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
        {t("credits.title")}
      </h2>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
        {groups.map((g) => (
          <div key={`${g.role}:${g.rawType}`} className="contents">
            <dt className="text-muted-foreground text-xs tracking-wide uppercase sm:pt-0.5">
              {g.role === "other" ? g.rawType : t(`credits.${g.role}`)}
            </dt>
            <dd className="min-w-0">
              {g.people.map((p, i) => (
                <span key={p.mbid}>
                  {i > 0 && ", "}
                  <Link
                    href={artistHref({ mbid: p.mbid, name: p.name })}
                    prefetch={false}
                    className="inline-block hover:underline pointer-coarse:py-1"
                  >
                    {p.name}
                  </Link>
                  {p.details.length > 0 && (
                    <span className="text-muted-foreground text-xs">
                      {" "}({p.details.join(", ")})
                    </span>
                  )}
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
