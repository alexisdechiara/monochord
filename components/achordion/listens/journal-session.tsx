import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { caaUrlFromListen } from "@/lib/clients/coverart";
import type { StoredListen } from "@/lib/listen-history-core";
import {
  foldSession,
  sessionCovers,
  sessionItems,
  type JournalSession as Session,
  type SessionItem,
} from "@/lib/listen-journal";
import { storedToListen } from "@/lib/listens-query";
import { dayPart } from "@/lib/track-owner-stats";
import { artistHref, releaseGroupHref } from "@/lib/entity-links";
import { CoverArt } from "@/components/achordion/cover-art";
import { ScrobbleListWithActions } from "@/components/achordion/scrobble-list-with-actions";
import { Reveal } from "./reveal";
import { useSpan } from "./use-span";

function Cover({ listen, size, className }: { listen: StoredListen; size: number; className?: string }) {
  return (
    <CoverArt
      src={caaUrlFromListen(storedToListen(listen).track_metadata, 250)}
      alt=""
      size={size}
      className={className}
      fallbackArtist={listen.artist}
      fallbackAlbum={listen.release}
      fallbackTrack={listen.release ? undefined : listen.track}
    />
  );
}

/** One listening session: when, how long, its covers and its tracks. */
export function JournalSession({
  session,
  day,
  username,
  timeZone,
}: {
  session: Session;
  day: "today" | "yesterday" | "other";
  username: string;
  timeZone: string;
}) {
  const t = useTranslations("Listens.session");
  const format = useFormatter();
  const span = useSpan();
  const time = (ts: number) =>
    format.dateTime(new Date(ts * 1000), { hour: "2-digit", minute: "2-digit", timeZone });
  const { shown, rest, hiddenTracks } = foldSession(sessionItems(session.listens));
  const covers = sessionCovers(session.listens);

  const list = (listens: StoredListen[]) => (
    <ScrobbleListWithActions
      key={`${listens[0].ts}-${listens.length}`}
      username={username}
      initialListens={listens.map(storedToListen)}
      clockTimeZone={timeZone}
      bare
    />
  );

  const lines = (items: SessionItem[]) => {
    const out: React.ReactNode[] = [];
    let tracks: StoredListen[] = [];
    const flush = () => {
      if (tracks.length) out.push(list(tracks));
      tracks = [];
    };
    for (const item of items) {
      if (item.kind === "track") {
        tracks.push(...item.listens);
        continue;
      }
      flush();
      const first = item.listens[0];
      out.push(
        <Reveal
          key={`${first.ts}-album`}
          more={t("tracks", { count: item.listens.length })}
          less={t("less")}
          summary={
            <>
              <Cover listen={first} size={52} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  <Link
                    href={releaseGroupHref({
                      mbid: first.releaseGroupMbid,
                      artist: first.artist,
                      title: item.release,
                    })}
                    prefetch={false}
                    className="hover:underline pointer-coarse:inline-block pointer-coarse:py-1"
                  >
                    {item.release}
                  </Link>
                </p>
                <p className="text-muted-foreground truncate text-xs">
                  {item.artist && (
                    <>
                      <Link
                        href={artistHref({ mbid: first.artistMbids[0], name: item.artist })}
                        prefetch={false}
                        className="hover:text-foreground pointer-coarse:inline-block pointer-coarse:py-1"
                      >
                        {item.artist}
                      </Link>
                      {" · "}
                    </>
                  )}
                  <span className="sm:hidden">{span(item.seconds)}</span>
                  <span className="hidden sm:inline">{t("inARow", { duration: span(item.seconds) })}</span>
                </p>
              </div>
            </>
          }
        >
          {list(item.listens)}
        </Reveal>,
      );
    }
    flush();
    return out;
  };

  return (
    <section className="border-border/60 overflow-hidden rounded-xl border">
      <header className="border-border/60 flex items-center justify-between gap-4 border-b px-4 py-3">
        <div className="min-w-0">
          <h4 className="text-sm font-semibold">{t(`name.${day}.${dayPart(session.startHour)}`)}</h4>
          <p className="text-muted-foreground mt-0.5 text-xs tabular-nums">
            {t("summary", {
              start: time(session.start),
              end: time(session.end),
              duration: span(session.end - session.start),
              tracks: session.listens.length,
            })}
          </p>
        </div>
        {covers.length > 1 && (
          <div className="hidden shrink-0 -space-x-2 sm:flex" aria-hidden>
            {covers.map((l) => (
              <Cover key={l.ts} listen={l} size={36} className="ring-background ring-2" />
            ))}
          </div>
        )}
      </header>
      <div className="px-4">
        {lines(shown)}
        {rest.length > 0 && (
          <div className="border-border/60 border-t">
            <Reveal
              more={t("more", { count: hiddenTracks })}
              less={t("less")}
              folded={lines(rest.filter((item) => item.kind === "album"))}
            >
              {lines(rest)}
            </Reveal>
          </div>
        )}
      </div>
    </section>
  );
}
