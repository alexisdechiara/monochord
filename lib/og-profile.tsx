import "server-only";

import { ImageResponse } from "next/og";
import { getFormatter, getTranslations } from "next-intl/server";
import { OgBrand } from "@/app/_og-brand";
import { artistColor } from "./artist-color";
import { ownerUsername } from "./owner-name";
import { ogNumbers, type OgNumbers } from "./share-data";
import { SHARE_CARDS, type ShareCardId, type SharePage, type SharePeriod } from "./share";

/**
 * Preview image (1200 × 630 PNG) of a profile page or a shared card:
 * one key number, the top 3 in their colours, the owner's name and
 * the brand. Satori constraints: inline styles, explicit colours.
 * Read from the cached history only; never throws (a crawler always
 * gets a PNG).
 */

export const OG_SIZE = { width: 1200, height: 630 };

const CARD_TITLE: Record<ShareCardId, string> = {
  "top-artists": "topArtistsTitle",
  "top-albums": "topAlbumsTitle",
  months: "monthsTitle",
  recent: "recentTitle",
};

const clamp = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);

export async function profileOgImage(
  target: { page: SharePage } | { card: ShareCardId; period: SharePeriod },
): Promise<ImageResponse> {
  const [tTabs, tOverview, tShare, tOg, format] = await Promise.all([
    getTranslations("Tabs"),
    getTranslations("Overview"),
    getTranslations("Share"),
    getTranslations("Og"),
    getFormatter(),
  ]);
  const owner = ownerUsername();
  const card = "card" in target ? target.card : null;
  const period: SharePeriod = card && SHARE_CARDS[card].period ? (target as { period: SharePeriod }).period : "1y";
  const numbers: OgNumbers = await ogNumbers(period).catch(() => ({
    total: 0,
    artists: [],
    albums: [],
    record: null,
  }));

  const eyebrow = card ? tOverview(CARD_TITLE[card]) : tTabs("page" in target ? target.page : "overview");
  const periodLabel = tShare(`periods.${period}`);
  const showAlbums = card === "top-albums";
  const rows = showAlbums
    ? numbers.albums.map((a) => ({
        key: `${a.release_group_mbid ?? a.release_group_name}`,
        name: a.release_group_name,
        sub: a.artist_name,
        count: a.listen_count,
        bg: "#404040",
        ink: "#fafafa",
      }))
    : numbers.artists.map((a) => {
        const c = artistColor({ mbid: a.artist_mbid, name: a.artist_name });
        return { key: a.artist_mbid ?? a.artist_name, name: a.artist_name, sub: null, count: a.listen_count, bg: c.bg, ink: c.ink };
      });
  const record =
    card === "months" && numbers.record
      ? tOg("bestMonth", {
          month: format.dateTime(new Date(Date.UTC(numbers.record.year, numbers.record.month - 1, 15)), {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          }),
        })
      : null;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          backgroundColor: "#0a0a0a",
          color: "#fafafa",
          fontFamily: "system-ui",
          padding: 64,
          gap: 64,
        }}
      >
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <div
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 999,
                  backgroundColor: "#262626",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 30,
                  fontWeight: 700,
                }}
              >
                {owner.charAt(0).toUpperCase()}
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: 32, fontWeight: 700 }}>{clamp(owner, 28)}</span>
                <span style={{ fontSize: 20, color: "#a3a3a3", textTransform: "uppercase", letterSpacing: 2 }}>
                  {clamp(eyebrow, 40)}
                </span>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", marginTop: 28 }}>
              <span style={{ fontSize: 120, fontWeight: 800, letterSpacing: -2, lineHeight: 1 }}>
                {format.number(numbers.total)}
              </span>
              <span style={{ fontSize: 30, color: "#d4d4d4", marginTop: 8 }}>
                {tOg("listensIn", { count: numbers.total, period: periodLabel })}
              </span>
              {record && <span style={{ fontSize: 24, color: "#a3a3a3", marginTop: 10 }}>{record}</span>}
            </div>
          </div>
          <OgBrand />
        </div>

        {rows.length > 0 && (
          <div
            style={{
              width: 470,
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              gap: 22,
              padding: 36,
              borderRadius: 24,
              backgroundColor: "#171717",
            }}
          >
            <span style={{ fontSize: 20, color: "#a3a3a3", textTransform: "uppercase", letterSpacing: 2 }}>
              {showAlbums ? tOg("top3Albums") : tOg("top3Artists")}
            </span>
            {rows.map((r) => (
              <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 18 }}>
                <div
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: showAlbums ? 10 : 999,
                    backgroundColor: r.bg,
                    color: r.ink,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 24,
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  {r.name.trim().charAt(0).toUpperCase() || "?"}
                </div>
                <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
                  <span style={{ fontSize: 30, fontWeight: 600 }}>{clamp(r.name, 22)}</span>
                  {r.sub && <span style={{ fontSize: 20, color: "#a3a3a3" }}>{clamp(r.sub, 30)}</span>}
                </div>
                <span style={{ fontSize: 26, color: "#d4d4d4" }}>{format.number(r.count)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    ),
    { ...OG_SIZE, headers: { "Cache-Control": "public, max-age=600, stale-while-revalidate=3600" } },
  );
}
