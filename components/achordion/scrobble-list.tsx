import type { ReactNode } from "react";
import type { Listen } from "@/lib/clients/listenbrainz";
import { ScrobbleRow } from "./scrobble-row";
import { useTranslations } from "next-intl";

export function ScrobbleList({
  listens,
  renderTrailing,
}: {
  listens: Listen[];
  /**
   * Optional per-row trailing slot — given the row's listen, return
   * the node rendered at the right edge after the relative time.
   * `LiveScrobbleList` uses this to inject the `<TrackActionsMenu>`
   * for signed-in viewers.
   */
  renderTrailing?: (listen: Listen, index: number) => ReactNode;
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
    <ul className="border-border/60 divide-border/60 divide-y rounded-xl border px-4">
      {listens.map((listen, i) => (
        <ScrobbleRow
          key={`${listen.listened_at}-${i}`}
          listen={listen}
          trailing={renderTrailing?.(listen, i)}
        />
      ))}
    </ul>
  );
}
