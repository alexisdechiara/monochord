import Link from "next/link";
import { CoverArt } from "./cover-art";
import { ReleaseTypeChip } from "./release-type-chip";
import { caaReleaseGroupUrl } from "@/lib/clients/coverart";
import type { DiscographyBucket } from "@/lib/clients/musicbrainz";
import { useTranslations } from "next-intl";

// Bucket headings live in the `Entity.bucket` messages. `Studio` is the
// synthetic bucket the artist page produces for the "Albums + EPs"
// filter: both primary types intermingled and sorted by date, with the
// release-type chip lighting up per cover so the mix stays scannable.

export function Discography({
  buckets,
  artistName,
}: {
  buckets: DiscographyBucket[];
  /** The artist whose discography this is — used for the iTunes→Deezer
   *  catalog cover fallback when Cover Art Archive has no art for a
   *  brand-new / niche release group. */
  artistName?: string;
}) {
  const t = useTranslations("Entity");
  if (buckets.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        {t("noReleases")}
      </p>
    );
  }
  return (
    <div className="space-y-12">
      {buckets.map((bucket) => (
        <section key={bucket.type}>
          <div className="mb-4 flex items-baseline justify-between">
            <h3 className="text-xs tracking-wide uppercase text-muted-foreground">
              {t.has(`bucket.${bucket.type}`) ? t(`bucket.${bucket.type}`) : bucket.type}
            </h3>
            <span className="text-muted-foreground/70 text-xs tabular-nums">
              {bucket.releaseGroups.length}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {bucket.releaseGroups.map((rg) => {
              const year = rg["first-release-date"]?.slice(0, 4);
              // Type chip only on the merged "Studio" bucket — single-
              // type buckets (Album-only / EP-only) don't need it
              // because the section header already labels them.
              const showChip = bucket.type === "Studio";
              return (
                <div key={rg.id} className="min-w-0">
                  <div className="group relative overflow-hidden rounded-md">
                    <Link
                      href={`/release-group/${rg.id}`}
                      prefetch={false} className="block"
                    >
                      <CoverArt
                        src={caaReleaseGroupUrl(rg.id, 250)}
                        alt={rg.title}
                        size={240}
                        className="aspect-square h-auto w-full transition-opacity group-hover:opacity-90"
                        rounded="md"
                        fallbackArtist={artistName}
                        fallbackAlbum={rg.title}
                        fallbackMbid={rg.id}
                      />
                    </Link>
                    {showChip && (
                      <ReleaseTypeChip type={rg["primary-type"]} />
                    )}
                  </div>
                  <p className="mt-2 truncate text-sm font-medium">
                    <Link
                      href={`/release-group/${rg.id}`}
                      prefetch={false} className="hover:underline"
                    >
                      {rg.title}
                    </Link>
                  </p>
                  <p className="text-muted-foreground/80 text-xs tabular-nums">
                    {year ?? "—"}
                    {rg["secondary-types"] && rg["secondary-types"].length > 0 && (
                      <span className="ml-2 capitalize">
                        {t.has(`releaseType.${rg["secondary-types"][0]}`)
                          ? t(`releaseType.${rg["secondary-types"][0]}`)
                          : rg["secondary-types"][0]}
                      </span>
                    )}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
