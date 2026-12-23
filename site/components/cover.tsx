import { cn } from "@/lib/utils";

/** Invented sleeves: no real artwork on this site. */
const COVERS = {
  waves: {
    bg: "#5b2a86",
    art: (
      <path
        d="M0 10Q10 2 20 10T40 10M0 18Q10 10 20 18T40 18M0 26Q10 18 20 26T40 26M0 34Q10 26 20 34T40 34"
        fill="none"
        stroke="#ff9ec4"
        strokeWidth="2"
      />
    ),
  },
  arcs: {
    bg: "#3b6fd1",
    art: (
      <g fill="#f2b8c6">
        <path d="M0 40A40 40 0 0 1 40 0v14a26 26 0 0 0-26 26z" />
        <circle cx="31" cy="31" r="5" />
      </g>
    ),
  },
  stripes: { bg: "#d9572b", art: <Stripes fill="#f7d9a8" /> },
  field: { bg: "#33472c", art: <Stripes fill="#d9c58b" /> },
  peak: {
    bg: "#23284f",
    art: <path d="M4 34 20 6l16 28zM20 18l-7 12h14z" fill="#ff7a59" fillRule="evenodd" />,
  },
  sun: {
    bg: "#0f3d3e",
    art: (
      <>
        <circle cx="20" cy="26" r="11" fill="#e2b75d" />
        <path d="M0 26h40v14H0z" fill="#0f3d3e" opacity=".55" />
      </>
    ),
  },
} as const;

function Stripes({ fill }: { fill: string }) {
  return (
    <>
      {[6, 13, 20, 27, 34].map((y, i) => (
        <path key={y} d={`M0 ${y}h40v3H0z`} fill={fill} opacity={1 - i * 0.15} />
      ))}
    </>
  );
}

export function Cover({ kind, className }: { kind: keyof typeof COVERS; className?: string }) {
  const { bg, art } = COVERS[kind];
  return (
    <svg
      viewBox="0 0 40 40"
      aria-hidden
      className={cn("block aspect-square shrink-0 rounded-lg", className)}
      style={{ background: bg }}
    >
      {art}
    </svg>
  );
}
