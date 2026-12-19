import { cn } from "@/lib/utils";

/*
 * Glyphs of the Achordion wordmark (MIT, jherskowitz/achordion), drawn
 * in its 174-unit-high grid. Each glyph keeps the coordinates it has in
 * the original mark; `MonochordMark` moves them into place. The "m" is
 * the "n" with a second arch.
 */
function GlyphO() {
  return (
    <path
      d="M399 63.5C423.506 63.5 444.5 84.5754 444.5 112C444.5 139.425 423.506 160.5 399 160.5C374.494 160.5 353.5 139.425 353.5 112C353.5 84.5754 374.494 63.5 399 63.5Z"
      stroke="currentColor"
      strokeWidth="27"
    />
  );
}

function GlyphN({ secondArch = false }: { secondArch?: boolean }) {
  const arch = (
    <>
      <path
        d="M917.5 172.5H891.5V112.479L892.021 112.5L917.021 113.518L917.5 113.537V172.5Z"
        fill="currentColor"
        stroke="currentColor"
      />
      <path
        d="M864.725 50C891.628 50 914.197 77.9522 916.943 113.787H891.842C890.637 102.231 886.682 92.5053 881.654 85.7168C875.554 77.4803 869.233 75 864.725 75C860.279 75.0001 854.114 77.4144 848.139 85.5898C843.186 92.3655 839.278 102.13 838.096 113.787H813C815.691 77.9523 837.822 50.0002 864.725 50Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="2"
      />
    </>
  );
  return (
    <>
      <path
        d="M838.5 172.5H812.5V60.2549L812.775 60.1162L837.775 47.5537L838.5 47.1895V172.5Z"
        fill="currentColor"
        stroke="currentColor"
      />
      {arch}
      {secondArch && <g transform="translate(79 0)">{arch}</g>}
    </>
  );
}

function GlyphC() {
  return (
    <path
      d="M181.452 50.0049C199.831 50.2468 216.208 59.1205 227 72.9023L203.09 86.5439C197.09 80.5401 189.067 77.0001 180.681 77C163.593 77 148 91.6905 148 112C148 132.31 163.593 147 180.681 147C188.463 147 195.933 143.952 201.764 138.715L225.886 152.478C214.942 165.657 198.75 174 180.681 174L179.909 173.995C147.304 173.566 121 145.974 121 112C121 77.7583 147.72 50 180.681 50L181.452 50.0049Z"
      fill="currentColor"
    />
  );
}

function GlyphH() {
  return (
    <>
      <path d="M311 114L336 118V174H311V114Z" fill="currentColor" />
      <rect x="232" y="8" width="25" height="166" fill="currentColor" />
      {/* The brand accent, where Achordion puts it on the dot of its "i". */}
      <path d="M257 0V12.5L232 7.87793L257 0Z" style={{ fill: "var(--achordion-brand)" }} />
      <path
        d="M283.702 58C310.533 58 333.054 84.2707 335.898 118H310.816C308.171 93.7637 292.459 83 283.702 83C275.176 83 259.661 93.5035 257.075 118H232C234.787 84.2707 256.871 58 283.702 58Z"
        fill="currentColor"
      />
    </>
  );
}

function GlyphR() {
  return (
    <>
      <rect x="462" y="113" width="27" height="60" fill="currentColor" />
      <path
        d="M462 113C462 78.2061 488.191 50 520.5 50C520.667 50 520.833 50.0024 521 50.0039L521 77.0078C520.833 77.0046 520.667 77 520.5 77C505.195 77 489.499 90.7582 489.012 111.983L489 113L462 113Z"
        fill="currentColor"
      />
    </>
  );
}

function GlyphD() {
  return (
    <>
      <path d="M639 114H614V11.1803L639 2V114Z" fill="currentColor" />
      <path
        d="M580 63.5C604.506 63.5 625.5 84.5754 625.5 112C625.5 139.425 604.506 160.5 580 160.5C555.494 160.5 534.5 139.425 534.5 112C534.5 84.5754 555.494 63.5 580 63.5Z"
        stroke="currentColor"
        strokeWidth="27"
      />
    </>
  );
}

/**
 * "monochord" in the Achordion wordmark's letterforms, same height and
 * spacing (about 5 units between glyphs), as an inline SVG. Dark parts
 * use `currentColor`; the one accent uses `--achordion-brand`.
 */
export function MonochordMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1065 174"
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      className={cn("h-5 w-auto", className)}
    >
      <g transform="translate(-812.5 0)"><GlyphN secondArch /></g>
      <g transform="translate(-151 0)"><GlyphO /></g>
      <g transform="translate(-500.5 0)"><GlyphN /></g>
      <g transform="translate(82 0)"><GlyphO /></g>
      <g transform="translate(424 0)"><GlyphC /></g>
      <g transform="translate(424 0)"><GlyphH /></g>
      <g transform="translate(425 0)"><GlyphO /></g>
      <g transform="translate(426 0)"><GlyphR /></g>
      <g transform="translate(426 0)"><GlyphD /></g>
    </svg>
  );
}
