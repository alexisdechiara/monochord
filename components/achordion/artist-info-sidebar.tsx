import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import type {
  ArtistDetail,
  ArtistExternalLink,
  ArtistMember,
} from "@/lib/clients/musicbrainz";
import { partitionArtistRelations } from "@/lib/clients/musicbrainz";
import { ExternalLinks } from "./external-links";
import {
  artistLabels,
  normalizeArtistRelations,
  relatedArtistRows,
} from "@/lib/artist-relations";

interface FactProps {
  label: string;
  children: React.ReactNode;
}

function Fact({ label, children }: FactProps) {
  return (
    <div>
      {/* Drop the /70 opacity on these definition-list labels —
          combined with text-xs they were failing WCAG AA contrast
          (Lighthouse a11y flag). Plain text-muted-foreground passes
          while staying visually quieter than the dd value. */}
      <dt className="text-muted-foreground text-xs tracking-wide uppercase">
        {label}
      </dt>
      <dd className="text-foreground mt-0.5 text-sm">{children}</dd>
    </div>
  );
}

/**
 * Format one membership span as a string ("1995–1998" / "1995–"),
 * with no words so it reads the same in every language. Returns null when there's no begin date to anchor it.
 */
function formatSpan(entry: ArtistMember): string | null {
  if (entry.begin && entry.end) return `${entry.begin}–${entry.end}`;
  if (entry.begin) return `${entry.begin}–`;
  return null;
}

interface CollapsedMember {
  artist: ArtistMember["artist"];
  /** Union of all roles across every span (e.g. ["lead vocals", "guitar"]). */
  attributes: string[];
  /** Each membership stint as a formatted string. */
  spans: string[];
}

/**
 * Collapse repeated entries for the same person into a single row.
 *
 * MB models membership as one relation per (artist, role, span) — so a
 * guitarist who left and rejoined a band, or a multi-instrumentalist
 * who played both keys and guitar, ends up as multiple `ArtistMember`
 * entries with the same `artist.id`. Rendering those raw produces a
 * noisy list with the same name repeated 3–5 times.
 *
 * We merge by mbid:
 *   - Attributes are unioned (case-insensitive dedupe; first-seen
 *     casing wins so MB's canonical capitalisation is preserved).
 *   - Spans are listed in begin-date order so a "left and rejoined"
 *     story reads chronologically (e.g. "1995–1998, 2010–").
 *   - Order of people is the order each one first appeared in the
 *     input, so MB's canonical ordering survives.
 */
function collapseMembers(entries: ArtistMember[]): CollapsedMember[] {
  const byId = new Map<string, CollapsedMember>();
  const seenAttrs = new Map<string, Set<string>>();
  for (const e of entries) {
    const id = e.artist.id;
    let row = byId.get(id);
    if (!row) {
      row = { artist: e.artist, attributes: [], spans: [] };
      byId.set(id, row);
      seenAttrs.set(id, new Set());
    }
    const attrSet = seenAttrs.get(id)!;
    for (const a of e.attributes ?? []) {
      const k = a.toLowerCase();
      if (!attrSet.has(k)) {
        attrSet.add(k);
        row.attributes.push(a);
      }
    }
    const span = formatSpan(e);
    if (span && !row.spans.includes(span)) row.spans.push(span);
  }
  // Sort each row's spans by begin year so "1995–1998, 2010–" reads
  // chronologically regardless of MB's relation order.
  for (const row of byId.values()) {
    row.spans.sort((a, b) => {
      const ya = parseInt(a.match(/\d{4}/)?.[0] ?? "0", 10);
      const yb = parseInt(b.match(/\d{4}/)?.[0] ?? "0", 10);
      return ya - yb;
    });
  }
  return Array.from(byId.values());
}

function MemberRow({ entry }: { entry: CollapsedMember }) {
  return (
    <li className="text-sm">
      <Link
        href={`/artist/${entry.artist.id}`}
        className="hover:underline"
      >
        {entry.artist.name}
      </Link>
      {entry.attributes.length > 0 && (
        <span className="text-muted-foreground/80 text-xs">
          {" · "}
          {entry.attributes.join(", ")}
        </span>
      )}
      {entry.spans.length > 0 && (
        // Same WCAG-AA contrast fix as the Fact label above — text-xs
        // at /70 opacity falls below threshold; plain muted color
        // passes.
        <span className="text-muted-foreground text-xs">
          {" "}({entry.spans.join(", ")})
        </span>
      )}
    </li>
  );
}

export async function ArtistInfoSidebar({
  artist,
  /**
   * Pre-filtered Links list — when supplied, replaces the URLs derived
   * from the artist's relations. The artist page splits relations into
   * streaming / social / other categories and feeds only the "other"
   * subset here so the sidebar doesn't double up on what the hero row
   * and bio block already show.
   */
  linksOverride,
}: {
  artist: ArtistDetail;
  linksOverride?: ArtistExternalLink[];
}) {
  const [t, format] = await Promise.all([getTranslations("Entity"), getFormatter()]);
  // MusicBrainz dates are "YYYY", "YYYY-MM" or "YYYY-MM-DD".
  const mbDate = (value: string) => {
    const [y, m, d] = value.split("-").map(Number);
    if (!y) return value;
    const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12));
    return format.dateTime(
      date,
      d ? { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }
        : m ? { month: "long", year: "numeric", timeZone: "UTC" }
        : { year: "numeric", timeZone: "UTC" },
    );
  };
  const partitioned = partitionArtistRelations(artist);
  // Collapse repeated entries for the same person — MB models each
  // (artist, role, span) as its own relation, so multi-instrumentalists
  // and rejoined-the-band members get listed multiple times in the raw
  // data. We merge them so each person shows up exactly once with all
  // their roles + spans combined.
  const members = collapseMembers(partitioned.members);
  const memberOf = collapseMembers(partitioned.memberOf);
  const urls = linksOverride ?? partitioned.urls;
  const related = relatedArtistRows(normalizeArtistRelations(artist.relations));
  const labels = artistLabels(artist.relations);
  const yearSpan = (begin: string | null, end: string | null) => {
    const b = begin?.slice(0, 4);
    const e = end?.slice(0, 4);
    return b ? (e && e !== b ? `${b}–${e}` : e ? b : `${b}–`) : null;
  };
  const lifeBegin = artist["life-span"]?.begin;
  const lifeEnd = artist["life-span"]?.end;
  const ended = artist["life-span"]?.ended;
  const isGroup = artist.type === "Group" || artist.type === "Orchestra";
  const formedLabel = isGroup ? t("formed") : t("born");
  const dissolvedLabel = isGroup ? t("disbanded") : t("died");

  const beginArea = artist["begin-area"]?.name;
  const area = artist.area?.name;

  const primaryAliases = (artist.aliases ?? [])
    .filter((a) => a.name !== artist.name)
    .filter((a) => !a.type || a.type === "Artist name")
    .slice(0, 4)
    .map((a) => a.name);

  return (
    <aside className="space-y-8">
      <dl className="space-y-4">
        {lifeBegin && <Fact label={formedLabel}>{mbDate(lifeBegin)}</Fact>}
        {(lifeEnd || ended) && (
          <Fact label={dissolvedLabel}>{lifeEnd ? mbDate(lifeEnd) : t("yes")}</Fact>
        )}
        {(beginArea || area) && (
          <Fact label={isGroup ? t("from") : t("bornIn")}>
            {beginArea ?? area}
          </Fact>
        )}
        {primaryAliases.length > 0 && (
          <Fact label={t("alsoKnownAs")}>{primaryAliases.join(" · ")}</Fact>
        )}
      </dl>

      {members.length > 0 && (
        <div>
          <h2 className="mb-2 text-xs tracking-wide uppercase text-muted-foreground">
            {t("members")}
          </h2>
          <ul className="space-y-1">
            {/* Plain mbid is unique now — collapseMembers() merges
                multiple stints for the same person into one row. */}
            {members.slice(0, 12).map((m) => (
              <MemberRow key={m.artist.id} entry={m} />
            ))}
          </ul>
        </div>
      )}

      {memberOf.length > 0 && (
        <div>
          <h2 className="mb-2 text-xs tracking-wide uppercase text-muted-foreground">
            {t("memberOf")}
          </h2>
          <ul className="space-y-1">
            {memberOf.slice(0, 12).map((m) => (
              <MemberRow key={m.artist.id} entry={m} />
            ))}
          </ul>
        </div>
      )}

      {related.length > 0 && (
        <div>
          <h2 className="mb-2 text-xs tracking-wide uppercase text-muted-foreground">
            {t("relatedArtists")}
          </h2>
          <ul className="space-y-1">
            {related.map((r) => (
              <li key={r.mbid} className="text-sm">
                <Link
                  href={`/artist/${r.mbid}`}
                  prefetch={false}
                  className="inline-block hover:underline pointer-coarse:py-1"
                >
                  {r.name}
                </Link>
                <span className="text-muted-foreground text-xs">
                  {" · "}
                  {t(`relations.${r.label}`)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {labels.length > 0 && (
        <div>
          <h2 className="mb-2 text-xs tracking-wide uppercase text-muted-foreground">
            {t("labels")}
          </h2>
          <ul className="space-y-1">
            {labels.map((l) => {
              const span = yearSpan(l.begin, l.end);
              return (
                <li key={l.mbid} className="text-sm">
                  <a
                    href={`https://musicbrainz.org/label/${l.mbid}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block hover:underline pointer-coarse:py-1"
                  >
                    {l.name}
                  </a>
                  {span && (
                    <span className="text-muted-foreground text-xs"> ({span})</span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Other Links + the "+ Add sources" tile inline. The tile
          lands on MB's /edit page, which is the one path users need
          to add OR correct any of the links here — replaces the
          standalone "Edit on MusicBrainz" footer that used to live
          below the sidebar. */}
      <div>
        <h2 className="mb-2 text-xs tracking-wide uppercase text-muted-foreground">
          {t("otherLinks")}
        </h2>
        <ExternalLinks
          links={urls}
        />
      </div>

    </aside>
  );
}
