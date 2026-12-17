/**
 * The owner's listening history as a downloadable file: CSV for a
 * spreadsheet, or JSON shaped like ListenBrainz's own listens so it can
 * be imported elsewhere. Pure and streamable: the route hands the
 * chunks to a ReadableStream, so a history of half a million listens
 * is never held as one string.
 */
import type { StoredListen } from "./listen-history-core.ts";

export const EXPORT_FORMATS = ["csv", "json"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export function isExportFormat(v: string): v is ExportFormat {
  return (EXPORT_FORMATS as readonly string[]).includes(v);
}

export const EXPORT_CONTENT_TYPE: Record<ExportFormat, string> = {
  csv: "text/csv; charset=utf-8",
  json: "application/json; charset=utf-8",
};

/** `monochord-<owner>-listens-YYYY-MM-DD.<ext>`, safe for a header. */
export function exportFileName(owner: string, format: ExportFormat, now: Date): string {
  const safe = owner.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60) || "owner";
  return `monochord-${safe}-listens-${now.toISOString().slice(0, 10)}.${format}`;
}

export const CSV_COLUMNS = [
  "listened_at",
  "listened_at_unix",
  "artist",
  "track",
  "release",
  "duration_ms",
  "recording_mbid",
  "release_mbid",
  "release_group_mbid",
  "artist_mbids",
  "submission_client",
  "recording_msid",
] as const;

/**
 * One CSV field (RFC 4180). A text cell starting with `=`, `+`, `@`, a
 * tab or a carriage return gets a leading apostrophe so a spreadsheet
 * doesn't run it as a formula. `-` is left alone: real names start with
 * it (`-M-`).
 */
export function csvField(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let s = value;
  if (/^[=+@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvRow(l: StoredListen): string {
  return [
    new Date(l.ts * 1000).toISOString(),
    l.ts,
    l.artist,
    l.track,
    l.release,
    l.durationMs,
    l.recordingMbid,
    l.releaseMbid,
    l.releaseGroupMbid,
    l.artistMbids.join(";"),
    l.client ?? null,
    l.msid,
  ]
    .map(csvField)
    .join(",");
}

/** A listen in ListenBrainz's own shape (what its export and import use). */
export function listenBrainzShape(l: StoredListen) {
  const info: Record<string, unknown> = {};
  if (l.recordingMbid) info.recording_mbid = l.recordingMbid;
  if (l.releaseMbid) info.release_mbid = l.releaseMbid;
  if (l.releaseGroupMbid) info.release_group_mbid = l.releaseGroupMbid;
  if (l.artistMbids.length > 0) info.artist_mbids = l.artistMbids;
  if (l.durationMs !== null) info.duration_ms = l.durationMs;
  if (l.client) info.submission_client = l.client;
  return {
    listened_at: l.ts,
    ...(l.msid ? { recording_msid: l.msid } : {}),
    track_metadata: {
      artist_name: l.artist,
      track_name: l.track,
      ...(l.release ? { release_name: l.release } : {}),
      additional_info: info,
    },
  };
}

/** Listens per chunk: small enough to stream, big enough to be cheap. */
const CHUNK = 2000;

/**
 * The file, chunk by chunk. CSV starts with a UTF-8 byte order mark so
 * Excel reads accents right. JSON is one array, oldest listen first like
 * a diary; CSV too.
 */
export function* exportChunks(listens: readonly StoredListen[], format: ExportFormat): Generator<string> {
  // The history is kept newest first; a file reads better oldest first.
  const n = listens.length;
  if (format === "csv") {
    yield `\uFEFF${CSV_COLUMNS.join(",")}\r\n`;
    for (let end = n; end > 0; end -= CHUNK) {
      const rows: string[] = [];
      for (let i = end - 1; i >= Math.max(0, end - CHUNK); i--) rows.push(csvRow(listens[i]));
      yield `${rows.join("\r\n")}\r\n`;
    }
    return;
  }
  yield "[";
  let first = true;
  for (let end = n; end > 0; end -= CHUNK) {
    const parts: string[] = [];
    for (let i = end - 1; i >= Math.max(0, end - CHUNK); i--) {
      parts.push(`${first ? "" : ","}\n${JSON.stringify(listenBrainzShape(listens[i]))}`);
      first = false;
    }
    yield parts.join("");
  }
  yield n > 0 ? "\n]\n" : "]\n";
}
