import "server-only";

import { getListenHistory, type HistoryStatus } from "./listen-history";
import type { StoredListen } from "./listen-history-core";
import { topsOf, nowSeconds, type AlbumTop, type ArtistTop } from "./listen-aggregate";
import { overviewStats, type MonthCount } from "./overview-stats";
import { displayTimeZone } from "./display-timezone";
import { listensInPeriod, SHARE_CARDS, type ShareCardId, type SharePeriod } from "./share";

/**
 * Data behind a shared card (embed page) and the preview images, read
 * from the cached history only: no ListenBrainz call, so an embed or a
 * crawler fetching a preview never waits on an upstream.
 */
export type CardData =
  | { kind: "artists"; rows: ArtistTop[]; total: number }
  | { kind: "albums"; rows: AlbumTop[]; total: number }
  | { kind: "months"; months: MonthCount[]; total: number }
  | { kind: "recent"; listens: StoredListen[] };

const CARD_ROWS = 8;
const RECENT_ROWS = 8;

export async function shareCardData(
  card: ShareCardId,
  period: SharePeriod,
): Promise<{ data: CardData; status: HistoryStatus }> {
  const { listens, status } = await getListenHistory();
  const now = nowSeconds();
  const tz = displayTimeZone();
  const per = SHARE_CARDS[card].period ? period : "1y";
  switch (card) {
    case "top-artists":
    case "top-albums": {
      const inPeriod = listensInPeriod(listens, per, now, tz);
      const tops = topsOf(inPeriod, CARD_ROWS);
      return {
        status,
        data:
          card === "top-artists"
            ? { kind: "artists", rows: tops.artists, total: inPeriod.length }
            : { kind: "albums", rows: tops.albums, total: inPeriod.length },
      };
    }
    case "months": {
      const stats = overviewStats(listens, now, tz);
      return { status, data: { kind: "months", months: stats.months, total: stats.listenCount } };
    }
    case "recent":
      return { status, data: { kind: "recent", listens: listens.slice(0, RECENT_ROWS) } };
  }
}

/** Numbers for a preview image: listens of the period and its top 3. */
export interface OgNumbers {
  total: number;
  artists: ArtistTop[];
  albums: AlbumTop[];
  /** Busiest month of the 12 (for the months card). */
  record: MonthCount | null;
}

export async function ogNumbers(period: SharePeriod): Promise<OgNumbers> {
  const { listens } = await getListenHistory();
  const now = nowSeconds();
  const tz = displayTimeZone();
  const inPeriod = listensInPeriod(listens, period, now, tz);
  const tops = topsOf(inPeriod, 3);
  const months = overviewStats(listens, now, tz).months;
  const record = months.reduce<MonthCount | null>(
    (best, m) => (m.count > 0 && (!best || m.count > best.count) ? m : best),
    null,
  );
  return { total: inPeriod.length, artists: tops.artists, albums: tops.albums, record };
}
