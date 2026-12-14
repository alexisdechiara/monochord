/**
 * Shared brand footer for OG cards: the "Monochord" text wordmark
 * above a short tagline. Satori (next/og) constraints: inline styles
 * only, explicit colours (no CSS variables, no currentColor).
 */

interface BrandProps {
  /** Tagline tone; default suits the dark OG background. */
  tone?: "default" | "muted";
}

export function OgBrand({ tone = "default" }: BrandProps) {
  const taglineColor = tone === "muted" ? "#737373" : "#a3a3a3";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span
        style={{
          fontSize: 40,
          fontWeight: 700,
          letterSpacing: -1,
          color: "#fafafa",
        }}
      >
        Monochord
      </span>
      <span style={{ fontSize: 20, color: taglineColor, letterSpacing: 0.2 }}>
        ListenBrainz
      </span>
    </div>
  );
}
