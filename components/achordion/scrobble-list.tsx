import { Fragment, type ReactNode } from "react";
import type { Listen } from "@/lib/clients/listenbrainz";
import { ScrobbleRow } from "./scrobble-row";
import { useTranslations } from "next-intl";

export function ScrobbleList({
  listens,
  renderTrailing,
  renderAfter,
  rowKey,
  bare = false,
  clockTimeZone,
}: {
  /** Rows show the hour in this zone instead of a relative time. */
  clockTimeZone?: string;
  listens: Listen[];
  /** No outer border: the list sits inside a card. */
  bare?: boolean;
  /**
   * Optional per-row trailing slot — given the row's listen, return
   * the node rendered at the right edge after the relative time.
   * `LiveScrobbleList` uses this to inject the `<TrackActionsMenu>`
   * for signed-in viewers.
   */
  renderTrailing?: (listen: Listen, index: number) => ReactNode;
  /** Optional `<li>` rendered right after a row (the owner's edit form). */
  renderAfter?: (listen: Listen, index: number) => ReactNode;
  /** Stable row key; defaults to time + position. */
  rowKey?: (listen: Listen, index: number) => string;
}) {
  const t = useTranslations("Listens");
  if (listens.length === 0) {
    return (
      <p className="text-muted-foreground py-12 text-center text-sm">
        {t("noListensYet")}
      </p>
    );
  }
  return (
    <ul className={bare ? "divide-border/60 divide-y" : "border-border/60 divide-border/60 divide-y rounded-xl border px-4"}>
      {listens.map((listen, i) => (
        <Fragment key={rowKey?.(listen, i) ?? `${listen.listened_at}-${i}`}>
          <ScrobbleRow
            listen={listen}
            clockTimeZone={clockTimeZone}
            trailing={renderTrailing?.(listen, i)}
          />
          {renderAfter?.(listen, i)}
        </Fragment>
      ))}
    </ul>
  );
}
