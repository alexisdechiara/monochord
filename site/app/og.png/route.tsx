import { ImageResponse } from "next/og";

export const dynamic = "force-static";

// "m" of the app icon, drawn larger: the share image needs no font.
const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#18181B"/><path d="M15 48V24M15 30a8.5 8.5 0 0 1 17 0V48M32 30a8.5 8.5 0 0 1 17 0V48" stroke="#FAFAFA" stroke-width="6.5" fill="none"/><path d="M11.75 25L18.25 13V25Z" fill="#9D7BFF"/></svg>`;

export function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 80,
          background: "linear-gradient(135deg, #ffffff 0%, #f3efff 100%)",
          color: "#18181b",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`data:image/svg+xml;utf8,${encodeURIComponent(MARK)}`} width={120} height={120} alt="" />
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 88, fontWeight: 700, letterSpacing: -3 }}>Monochord</div>
          <div style={{ fontSize: 38, color: "#52525b", marginTop: 12, maxWidth: 900 }}>
            Your ListenBrainz listening history, on your own server.
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
