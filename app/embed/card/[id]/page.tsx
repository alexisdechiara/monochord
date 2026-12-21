import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { CoverArt } from "@/components/achordion/cover-art";
import { RelativeTime } from "@/components/achordion/relative-time";
import { artistColor } from "@/lib/artist-color";
import { caaReleaseGroupUrl } from "@/lib/clients/coverart";
import { artistHref, recordingHref, releaseGroupHref } from "@/lib/entity-links";
import type { AlbumTop } from "@/lib/listen-aggregate";
import { ownerUsername } from "@/lib/owner-name";
import { parseCardId, parsePeriod, parseTheme, SHARE_CARDS, type ShareCardId } from "@/lib/share";
import { shareCardData, type CardData } from "@/lib/share-data";
import { siteUrl } from "@/lib/site-url";
import { nameParams } from "@/lib/i18n/elision";

/**
 * One profile card alone, for an iframe on another site:
 * `/embed/card/<id>?period=30d|90d|1y|all&theme=light|dark|auto`.
 * No site header, no tabs, no share button; links break out of the
 * iframe (`target="_top"`). Read from the cached history only.
 */

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ period?: string | string[]; theme?: string | string[] }>;
}

const TITLE_KEY: Record<ShareCardId, string> = {
  "top-artists": "topArtistsTitle",
  "top-albums": "topAlbumsTitle",
  months: "monthsTitle",
  recent: "recentTitle",
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const card = parseCardId((await params).id);
  if (!card) return {};
  const t = await getTranslations("Overview");
  return { title: `${t(TITLE_KEY[card])} · ${ownerUsername()}`, robots: { index: false } };
}

function coverFor(a: AlbumTop): string | null {
  if (a.caa_release_mbid && a.caa_id) {
    return `https://archive.org/download/mbid-${a.caa_release_mbid}/mbid-${a.caa_release_mbid}-${a.caa_id}_thumb250.jpg`;
  }
  return a.release_group_mbid ? caaReleaseGroupUrl(a.release_group_mbid, 250) : null;
}

export default async function EmbedCardPage({ params, searchParams }: PageProps) {
  const card = parseCardId((await params).id);
  if (!card) notFound();
  const sp = await searchParams;
  const period = parsePeriod(sp.period);
  const theme = parseTheme(sp.theme);
  const hasPeriod = SHARE_CARDS[card].period;

  const [{ data, status }, t, tShare, tEmbed, format] = await Promise.all([
    shareCardData(card, period),
    getTranslations("Overview"),
    getTranslations("Share"),
    getTranslations("EmbedCard"),
    getFormatter(),
  ]);
  const site = siteUrl();
  const owner = ownerUsername();
  const abs = (href: string) => (href.startsWith("http") ? href : `${site}${href}`);

  const subtitle = hasPeriod
    ? tShare(`periods.${period}`)
    : card === "recent"
      ? t("recentSubtitle")
      : t("last12Months");
  const themeClass =
    theme === "light" ? "embed-theme-light" : theme === "dark" ? "embed-theme-dark" : "";

  const isEmpty =
    (data.kind === "artists" || data.kind === "albums") ? data.rows.length === 0
    : data.kind === "months" ? data.total === 0
    : data.listens.length === 0;

  return (
    <main className={`${themeClass} bg-background text-foreground min-h-screen p-2`}>
      <article className="border-border/60 bg-card flex min-h-[calc(100vh-1rem)] min-w-0 flex-col overflow-hidden rounded-xl border p-4">
        <header className="mb-3 flex items-baseline justify-between gap-3">
          <h1 className="truncate text-[15px] leading-5 font-semibold">{t(TITLE_KEY[card])}</h1>
          <p className="text-muted-foreground shrink-0 text-xs">{subtitle}</p>
        </header>

        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          {isEmpty ? (
            <p className="text-muted-foreground py-6 text-center text-xs" role="status">
              {status.state === "ready" ? tEmbed("empty") : tEmbed("building")}
            </p>
          ) : (
            <CardBody data={data} abs={abs} format={format} />
          )}
        </div>

        <footer className="text-muted-foreground border-border/60 mt-3 flex items-center justify-between gap-3 border-t pt-2 text-xs">
          <a
            href={site}
            target="_top"
            className="hover:text-foreground truncate underline-offset-4 hover:underline"
            aria-label={tEmbed("open", nameParams("name", owner))}
          >
            {tEmbed("via", { name: owner })} · Monochord
          </a>
          {data.kind !== "recent" && (
            <span className="shrink-0 tabular-nums">
              {tEmbed("listens", { count: data.total })}
            </span>
          )}
        </footer>
      </article>
    </main>
  );
}

function CardBody({
  data,
  abs,
  format,
}: {
  data: CardData;
  abs: (href: string) => string;
  format: Awaited<ReturnType<typeof getFormatter>>;
}) {
  const link = "hover:underline underline-offset-4";
  switch (data.kind) {
    case "artists": {
      const max = data.rows[0]?.listen_count ?? 1;
      return (
        <ol className="space-y-2">
          {data.rows.map((a, i) => {
            const c = artistColor({ mbid: a.artist_mbid, name: a.artist_name });
            return (
              <li key={`${a.artist_mbid ?? a.artist_name}-${i}`} className="flex items-center gap-2.5">
                <span
                  aria-hidden
                  className="flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                  style={{ background: c.bg, color: c.ink }}
                >
                  {a.artist_name.trim().charAt(0).toUpperCase() || "?"}
                </span>
                <div className="min-w-0 flex-1">
                  <a
                    href={abs(artistHref({ mbid: a.artist_mbid, name: a.artist_name }))}
                    target="_top"
                    className={`block truncate text-sm font-medium ${link}`}
                  >
                    {a.artist_name}
                  </a>
                  <div className="bg-muted mt-1 h-1 w-full overflow-hidden rounded-full">
                    <div className="h-full" style={{ width: `${Math.round((a.listen_count / max) * 100)}%`, background: c.bg }} />
                  </div>
                </div>
                <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{format.number(a.listen_count)}</span>
              </li>
            );
          })}
        </ol>
      );
    }
    case "albums": {
      const max = data.rows[0]?.listen_count ?? 1;
      return (
        <ol className="space-y-2">
          {data.rows.map((a, i) => (
            <li key={`${a.release_group_mbid ?? a.release_group_name}-${i}`} className="flex items-center gap-2.5">
              <CoverArt
                src={coverFor(a)}
                alt={a.release_group_name}
                size={32}
                fallbackArtist={a.artist_name}
                fallbackAlbum={a.release_group_name}
                fallbackMbid={a.release_group_mbid}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm leading-4 font-medium">
                  <a
                    href={abs(releaseGroupHref({ mbid: a.release_group_mbid, artist: a.artist_name, title: a.release_group_name }))}
                    target="_top"
                    className={link}
                  >
                    {a.release_group_name}
                  </a>
                </p>
                <p className="text-muted-foreground truncate text-xs leading-4">
                  <a href={abs(artistHref({ mbid: a.artist_mbids[0], name: a.artist_name }))} target="_top" className={link}>
                    {a.artist_name}
                  </a>
                </p>
                <div className="bg-muted mt-1 h-1 w-full overflow-hidden rounded-full">
                  <div className="bg-chart-1 h-full" style={{ width: `${Math.round((a.listen_count / max) * 100)}%` }} />
                </div>
              </div>
              <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{format.number(a.listen_count)}</span>
            </li>
          ))}
        </ol>
      );
    }
    case "months": {
      const max = Math.max(1, ...data.months.map((m) => m.count));
      const label = (m: { year: number; month: number }, style: "narrow" | "long") =>
        format.dateTime(new Date(Date.UTC(m.year, m.month - 1, 15)), {
          month: style,
          ...(style === "long" ? { year: "numeric" } : {}),
          timeZone: "UTC",
        });
      return (
        <figure className="flex h-full min-h-40 flex-col">
          <ol className="flex min-h-0 flex-1 items-end gap-1">
            {data.months.map((m) => (
              <li key={`${m.year}-${m.month}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                <span className="sr-only">
                  {label(m, "long")} : {format.number(m.count)}
                </span>
                <div
                  aria-hidden
                  className="bg-chart-1 w-full rounded-t-sm"
                  style={{ height: `${Math.max(2, Math.round((m.count / max) * 100))}%`, opacity: m.count === max ? 1 : 0.72 }}
                />
                <span aria-hidden className="text-muted-foreground text-[10px] uppercase">
                  {label(m, "narrow")}
                </span>
              </li>
            ))}
          </ol>
        </figure>
      );
    }
    case "recent":
      return (
        <ol className="space-y-2">
          {data.listens.map((l) => (
            <li key={`${l.ts}-${l.msid}`} className="flex items-baseline gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm leading-5 font-medium">
                  <a href={abs(recordingHref({ mbid: l.recordingMbid, artist: l.artist, title: l.track }))} target="_top" className={link}>
                    {l.track}
                  </a>
                </p>
                <p className="text-muted-foreground truncate text-xs">
                  <a href={abs(artistHref({ mbid: l.artistMbids[0], name: l.artist }))} target="_top" className={link}>
                    {l.artist}
                  </a>
                </p>
              </div>
              <RelativeTime value={l.ts} asTime className="text-muted-foreground shrink-0 text-xs tabular-nums" />
            </li>
          ))}
        </ol>
      );
  }
}
