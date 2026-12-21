import { useTranslations } from "next-intl";
import { cachedImageSrc } from "@/lib/image-proxy";
import { audioDbArtistUrl, type AudioDbArtist } from "@/lib/audiodb";
import { nameParams } from "@/lib/i18n/elision";

/**
 * Sits at the top of the page, so its picture loads eagerly: a lazy one
 * left the dark strip empty for a few seconds.
 *
 * TheAudioDB banner (or, without one, the logo on a dark strip, since
 * those logos are drawn for dark backgrounds) at the top of the artist
 * page, credited with a link back. Renders nothing when there is
 * neither.
 */
export function ArtistArtwork({
  artist,
  name,
}: {
  artist: AudioDbArtist | null;
  name: string;
}) {
  const t = useTranslations("Entity");
  if (!artist || (!artist.banner && !artist.logo)) return null;
  return (
    <figure className="animate-in fade-in mb-6 duration-300">
      {artist.banner ? (
        <div className="bg-muted aspect-[1000/185] w-full overflow-hidden rounded-xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={artist.banner}
            alt={t("bannerAlt", nameParams("name", name))}
            loading="eager"
            decoding="async"
            className="animate-in fade-in size-full object-cover duration-300"
          />
        </div>
      ) : (
        <div className="flex h-24 w-full items-center justify-center overflow-hidden rounded-xl bg-neutral-900 px-6 sm:h-28">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={cachedImageSrc(artist.logo!, 320)}
            alt={t("logoAlt", nameParams("name", name))}
            loading="eager"
            decoding="async"
            className="animate-in fade-in max-h-full max-w-full object-contain py-3 duration-300"
          />
        </div>
      )}
      <figcaption className="text-muted-foreground mt-1.5 text-right text-xs">
        <a
          href={audioDbArtistUrl(artist.id)}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-foreground inline-block pointer-coarse:px-1 pointer-coarse:py-1"
        >
          {t("imagesByAudioDb")}
        </a>
      </figcaption>
    </figure>
  );
}
