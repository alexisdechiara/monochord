"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import type { Listen } from "@/lib/clients/listenbrainz";
import { editListenAction } from "@/app/(app)/track/actions";
import { isUnchanged, LISTEN_FIELD_MAX, parseListenEdit, sameAfterFolding } from "@/lib/listen-edit";
import { listenMsid } from "@/lib/listen-ref";
import type { ListenBrainzErrorKey } from "@/lib/upstream-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { openUpstreamDetails } from "./upstream-details";
import { UpstreamDetailsButton } from "./upstream-details-button";

/**
 * Inline form to correct a listen's title, artist or album (owner
 * only). The time can't change: the corrected copy is sent at the same
 * `listened_at`, then the old listen is deleted (see
 * `editListenAction`). On failure the form stays open with the input
 * kept, and says whether anything was deleted.
 */
export function ListenEditForm({
  listen,
  timeZone,
  onClose,
  onSaved,
}: {
  listen: Listen;
  timeZone?: string;
  onClose: () => void;
  /** Called with the corrected fields so the row updates at once. */
  onSaved: (edit: { track: string; artist: string; release: string | null }) => void;
}) {
  const t = useTranslations("Actions");
  const tUpstream = useTranslations("Upstream");
  const format = useFormatter();
  const id = useId();
  const meta = listen.track_metadata;
  const current = {
    track: meta.track_name,
    artist: meta.artist_name,
    release: meta.release_name ?? null,
  };
  const [track, setTrack] = useState(current.track);
  const [artist, setArtist] = useState(current.artist);
  const [release, setRelease] = useState(current.release ?? "");
  const [failed, setFailed] = useState(false);
  // Why, when ListenBrainz is what failed.
  const [reason, setReason] = useState<ListenBrainzErrorKey | null>(null);
  const [pending, start] = useTransition();
  const firstRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  const time = format.dateTime(new Date(listen.listened_at * 1000), {
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  });
  const edit = parseListenEdit({ track, artist, release });
  const msid = listenMsid(listen);
  // Only case or spacing changed: ListenBrainz may see the same listen,
  // and the delete that follows would remove the only copy.
  const caseOnly = !!edit && !isUnchanged(edit, current) && sameAfterFolding(edit, current);
  const canSave = !!edit && !!msid && !isUnchanged(edit, current) && !caseOnly && !pending;

  function save() {
    if (!edit || !msid || !canSave) return;
    setFailed(false);
    start(async () => {
      const durationMs = meta.additional_info?.duration_ms;
      const result = await editListenAction({
        recordingMsid: msid,
        listenedAt: listen.listened_at,
        track: edit.track,
        artist: edit.artist,
        release: edit.release,
        durationMs: typeof durationMs === "number" ? durationMs : null,
        currentTrack: current.track,
        currentArtist: current.artist,
        currentRelease: current.release,
      });
      if (result.ok) {
        toast.success(t("edited"));
        onSaved(edit);
        return;
      }
      if (result.error === "editPartial") {
        // Both copies exist now: show the corrected one and say so.
        toast.error(t("errors.editPartial"), {
          duration: 12_000,
          ...(result.upstream
            ? { action: { label: tUpstream("seeMore"), onClick: openUpstreamDetails } }
            : {}),
        });
        onSaved(edit);
        return;
      }
      if (result.error === "editNoEffect") {
        // Nothing was deleted: the listen stays as it was.
        toast.error(t("errors.editNoEffect"), { duration: 12_000 });
        onClose();
        return;
      }
      setReason(result.upstream ?? null);
      setFailed(true);
    });
  }

  return (
    <li className="py-3">
      <div
        role="group"
        aria-label={t("editTitle", { time })}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
            e.preventDefault();
            save();
          }
        }}
        className="bg-muted/40 rounded-lg p-3"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <Field id={`${id}-t`} label={t("fieldTrack")}>
            <Input
              ref={firstRef}
              id={`${id}-t`}
              value={track}
              maxLength={LISTEN_FIELD_MAX}
              autoComplete="off"
              aria-invalid={!track.trim() || undefined}
              onChange={(e) => setTrack(e.target.value)}
            />
          </Field>
          <Field id={`${id}-a`} label={t("fieldArtist")}>
            <Input
              id={`${id}-a`}
              value={artist}
              maxLength={LISTEN_FIELD_MAX}
              autoComplete="off"
              aria-invalid={!artist.trim() || undefined}
              onChange={(e) => setArtist(e.target.value)}
            />
          </Field>
          <Field id={`${id}-r`} label={t("fieldAlbum")}>
            <Input
              id={`${id}-r`}
              value={release}
              maxLength={LISTEN_FIELD_MAX}
              autoComplete="off"
              onChange={(e) => setRelease(e.target.value)}
            />
          </Field>
          <div className="text-muted-foreground flex flex-col gap-1 text-xs">
            <span>{t("fieldTime")}</span>
            <span className="text-foreground flex h-9 items-center text-sm tabular-nums pointer-coarse:h-11">
              {t("timeUnchanged", { time })}
            </span>
          </div>
        </div>
        <div className="mt-3 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p
            className={caseOnly ? "min-w-0 text-xs leading-5 text-amber-700 dark:text-amber-400" : "text-muted-foreground min-w-0 text-xs leading-5"}
            aria-live="polite"
          >
            {!msid ? t("noMsid") : caseOnly ? t("caseOnly") : t("editHelp")}
          </p>
          <div className="flex shrink-0 gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose} className="pointer-coarse:min-h-11">
              {t("cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={save}
              disabled={!canSave}
              aria-busy={pending || undefined}
              className="pointer-coarse:min-h-11"
            >
              {pending ? t("saving") : t("save")}
            </Button>
          </div>
        </div>
        {failed && (
          <div role="alert" className="mt-3 flex flex-col items-start gap-2 text-sm sm:flex-row sm:items-center">
            <p className="min-w-0 flex-1">
              <span className="text-destructive font-semibold">{t("editFailedTitle")}</span>{" "}
              <span className="text-muted-foreground">
                {reason ? `${tUpstream(`reasons.${reason}.body`)} ` : null}
                {t("editFailedBody")}
              </span>
            </p>
            <div className="flex shrink-0 flex-wrap gap-2">
              {reason && <UpstreamDetailsButton />}
              <Button type="button" variant="outline" size="sm" onClick={save} className="pointer-coarse:min-h-11">
                {t("retry")}
              </Button>
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-muted-foreground text-xs">
        {label}
      </label>
      {children}
    </div>
  );
}
