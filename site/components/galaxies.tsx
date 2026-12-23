import { getTranslations } from "next-intl/server";

/* A drawn stand-in for the app's Relations map: seeded, so it never moves. */
const CLUSTERS = [
  { id: "electronic", x: 150, y: 112, r: 72, n: 24, color: "#10b981" },
  { id: "rap", x: 330, y: 92, r: 68, n: 24, color: "#8b5cf6" },
  { id: "rock", x: 462, y: 208, r: 66, n: 22, color: "#f59e0b" },
  { id: "soul", x: 292, y: 262, r: 52, n: 18, color: "#ec4899" },
  { id: "ambient", x: 118, y: 292, r: 46, n: 15, color: "#06b6d4" },
] as const;

function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const random = seeded(77);
const round = (n: number) => Math.round(n * 10) / 10;

const STARS = CLUSTERS.flatMap((c) =>
  Array.from({ length: c.n }, (_, i) => {
    // The golden angle spreads the dots evenly; the noise keeps it from looking drawn.
    const angle = i * 2.4 + random() * 0.7;
    const d = c.r * Math.sqrt((i + 0.6) / c.n) * (0.85 + random() * 0.2);
    return {
      x: round(c.x + Math.cos(angle) * d),
      y: round(c.y + Math.sin(angle) * d * 0.85),
      size: round(i % 6 === 0 ? 5 + random() * 2.5 : 1.8 + random() * 2.6),
      color: c.color,
      cluster: c.id,
    };
  }),
);

const LINKS = STARS.flatMap((a, i) => {
  // Mostly within a galaxy, now and then across to another.
  const near = STARS.filter((b, j) => j > i && b.cluster === a.cluster);
  const pool = random() < 0.25 ? STARS : near;
  const b = pool[Math.floor(random() * pool.length)];
  if (!b || b === a) return [];
  return [`M${a.x} ${a.y}Q${round((a.x + b.x) / 2 + 12)} ${round((a.y + b.y) / 2 - 18)} ${b.x} ${b.y}`];
}).join("");

export async function Galaxies() {
  const t = await getTranslations("Showcase.galaxies");
  return (
    <svg viewBox="0 0 560 350" role="img" aria-label={t("picture")} className="block w-full">
      <path d={LINKS} fill="none" stroke="#a99be0" strokeOpacity=".28" />
      {STARS.map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r={s.size} fill={s.color} />
      ))}
      {CLUSTERS.map((c) => (
        <text
          key={c.id}
          x={c.x}
          y={round(c.y - c.r * 0.85 - 10)}
          textAnchor="middle"
          fill="#fff"
          stroke="#0c0a14"
          strokeWidth="4"
          paintOrder="stroke"
          className="text-[24px] font-semibold sm:text-[15px]"
        >
          {t(`genres.${c.id}`)}
        </text>
      ))}
    </svg>
  );
}
