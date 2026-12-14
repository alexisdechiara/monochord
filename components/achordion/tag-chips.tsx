import type { TagOrGenreEntry } from "@/lib/merge-tags-genres";

/**
 * Read-only MusicBrainz tag / genre chips for an entity page.
 * (Tag voting from the original Achordion is intentionally removed:
 * Monochord is a read-only view of the catalogue.)
 */
export function TagChips({
  initialTags,
  limit = 8,
}: {
  entity?: "artist" | "release-group" | "recording" | "release";
  mbid?: string;
  initialTags: TagOrGenreEntry[];
  limit?: number;
}) {
  const visible = initialTags.slice(0, limit);
  if (visible.length === 0) return null;
  return (
    <ul className="flex flex-wrap items-center gap-1.5">
      {visible.map((t) => (
        <li
          key={t.name}
          className="border-border/60 text-muted-foreground inline-flex items-center rounded-full border px-3 py-0.5 text-xs pointer-coarse:py-1 pointer-coarse:text-sm"
        >
          {t.name}
        </li>
      ))}
    </ul>
  );
}
