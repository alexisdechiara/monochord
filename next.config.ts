import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

/**
 * Content-Security-Policy. Every external host the app intentionally
 * talks to is listed; when adding a new API / image source, extend the
 * right directive or the request is blocked.
 */
const CSP = [
  "default-src 'self'",
  // 'unsafe-inline' covers Next 16 inline boot scripts; 'unsafe-eval'
  // covers the webpack dev runtime (no effect on the bundled prod output).
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  // Tailwind v4 + Radix style props inject runtime inline styles.
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  // Cover art (CAA / archive.org), MusicBrainz, Wikimedia photos,
  // DiceBear avatars, favicons (Google s2), iTunes / Deezer artwork
  // fallbacks, fanart.tv artist photos.
  "img-src 'self' data: blob: https://archive.org https://*.archive.org https://coverartarchive.org https://musicbrainz.org https://gravatar.com https://api.dicebear.com https://upload.wikimedia.org https://commons.wikimedia.org https://thumb.wikimedia.org https://www.google.com https://*.gstatic.com https://*.mzstatic.com https://*.dzcdn.net https://assets.fanart.tv https://r2.theaudiodb.com https://www.theaudiodb.com",
  "connect-src 'self' https://api.listenbrainz.org https://listenbrainz.org https://musicbrainz.org https://coverartarchive.org https://archive.org https://*.archive.org https://api.dicebear.com",
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // No `upgrade-insecure-requests`: headers are fixed at build time, and
  // on an instance served over plain HTTP (a LAN test) it would ask for
  // the app's own JS and CSS over HTTPS and break the page. Every
  // external source above is https-only already. (HSTS below is ignored
  // by browsers on plain HTTP, so it is safe to keep.)
].join("; ");

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

/** Top-level public assets: stable URL, content may change per deploy. */
const STATIC_ASSET_CACHE = {
  key: "Cache-Control",
  value: "public, max-age=86400, must-revalidate",
};

// Note: no shared CDN cache headers on pages. The interface language
// follows each visitor's browser, so HTML is not identical for everyone.

const nextConfig: NextConfig = {
  // Don't advertise the framework in every response.
  poweredByHeader: false,
  // Self-contained server bundle (.next/standalone) for the Docker image.
  output: "standalone",
  async redirects() {
    // Single-user dashboard: legacy multi-user profile URLs land on the
    // owner's overview.
    return [
      { source: "/user", destination: "/", permanent: false },
      { source: "/user/:path*", destination: "/", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        // Everything except /embed/*, which must stay iframe-able.
        source: "/((?!embed).*)",
        headers: SECURITY_HEADERS,
      },
      {
        source: "/embed/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: CSP.replace("frame-ancestors 'self'", "frame-ancestors *"),
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        source: "/:file(.*\\.(?:png|jpg|jpeg|webp|svg|ico|gif|avif))",
        headers: [STATIC_ASSET_CACHE],
      },
    ];
  },
  images: {
    // Default 60s is too short for our use — MB / Wikipedia / CAA
    // images don't churn on the timescale of a user reload, and
    // the Next image optimizer caches by URL anyway. 30 days
    // matches what cache-busting platforms like CAA expect.
    minimumCacheTTL: 60 * 60 * 24 * 30,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "coverartarchive.org",
      },
      {
        protocol: "https",
        hostname: "archive.org",
      },
      {
        protocol: "https",
        hostname: "ia.media-imager.archive.org",
      },
      {
        protocol: "https",
        hostname: "musicbrainz.org",
      },
      {
        protocol: "https",
        hostname: "gravatar.com",
      },
    ],
  },
};

const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
