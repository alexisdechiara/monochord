import { NextResponse } from "next/server";
import { isInstanceConfigured } from "@/lib/instance-config";
import type { NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { isMalformedEntityPath } from "@/lib/request-params";
import { LOCALE_COOKIE, resolveLocale, type Locale } from "@/lib/i18n/config";

/**
 * Request gate (Next 16 `proxy.ts`, the former `middleware.ts`).
 *
 * Monochord is self-hosted behind a reverse proxy (Dokploy / Traefik),
 * so there is no edge firewall in front of it. This file keeps the two
 * cheap protections that matter for a single-instance deployment:
 *
 *  1. AI-training and SEO-scraper user agents get a 403. They would
 *     otherwise fan out MusicBrainz / ListenBrainz calls on every
 *     entity URL they discover.
 *  2. A per-IP rate limit on page renders (in-memory, see
 *     `lib/rate-limit.ts`). It fails open: a limiter error never takes
 *     the site down.
 *
 * Link-preview crawlers (Slack, Discord, Mastodon…) short-circuit first
 * so shared links always unfurl.
 */

const BLOCKED_UA =
  /(GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|Claude-Web|anthropic-ai|CCBot|PerplexityBot|Google-Extended|Applebot-Extended|Bytespider|Amazonbot|Meta-ExternalAgent|DuckAssistBot|Diffbot|AhrefsBot|SemrushBot|MJ12bot|DotBot|PetalBot|DataForSeoBot|BLEXBot|SeekportBot|Barkrowler)/i;

/** Mirrors the preview-crawler allow rule in `app/robots.ts`. */
const ALLOWLIST_UA =
  /(facebookexternalhit|Facebot|Twitterbot|LinkedInBot|Slackbot-LinkExpanding|Slackbot|Slack-ImgProxy|Discordbot|Bluesky Cardyb|Mastodon|WhatsApp|TelegramBot|Pinterest|redditbot|Applebot|SkypeUriPreview)/i;

export async function proxy(request: NextRequest) {
  const ua = request.headers.get("user-agent") ?? "";

  if (ALLOWLIST_UA.test(ua)) return NextResponse.next();

  if (BLOCKED_UA.test(ua)) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  // `/artist/<not an MBID>` and friends: a 404 straight away (rendered
  // by the app's not-found page) instead of a MusicBrainz 400 turned
  // into an error page, and no place taken in the MusicBrainz queue.
  if (isMalformedEntityPath(request.nextUrl.pathname)) {
    return NextResponse.rewrite(new URL("/_monochord/not-found", request.url));
  }

  // A fresh instance has no owner yet: every page leads to the setup
  // wizard until someone completes it (API routes answer on their own).
  const { pathname } = request.nextUrl;
  if (
    !pathname.startsWith("/setup") &&
    !pathname.startsWith("/api/") &&
    !isInstanceConfigured()
  ) {
    return NextResponse.redirect(new URL("/setup", request.url));
  }

  // Prefetches and RSC payload fetches belong to a page the visitor
  // already loaded; counting them would rate-limit normal navigation.
  const isPrefetch =
    request.headers.get("next-router-prefetch") === "1" ||
    request.headers.get("rsc") === "1" ||
    request.headers.get("purpose") === "prefetch";
  if (!isPrefetch) {
    try {
      const rl = await checkRateLimit("page", request);
      if (!rl.ok) {
        const locale = resolveLocale(
          request.cookies.get(LOCALE_COOKIE)?.value,
          request.headers.get("accept-language"),
        );
        return rateLimitedResponse(locale);
      }
    } catch (err) {
      console.error("[proxy] rate-limit check failed — allowing:", err);
    }
  }

  // `?default-theme=1` / `=0`: show (or stop showing) Monochord's own
  // theme to this browser. The header covers this very request, the
  // cookie the next ones.
  const defaultTheme = request.nextUrl.searchParams.get("default-theme");
  if (defaultTheme === "1" || defaultTheme === "0") {
    const headers = new Headers(request.headers);
    headers.set("x-monochord-default-theme", defaultTheme);
    const res = NextResponse.next({ request: { headers } });
    res.cookies.set("monochord-default-theme", defaultTheme, {
      path: "/",
      sameSite: "lax",
      maxAge: defaultTheme === "1" ? 60 * 60 * 24 * 30 : 0,
    });
    return res;
  }

  return NextResponse.next();
}

// Plain HTML (no React, no next-intl): this runs before any page code.
const RATE_LIMIT_COPY: Record<
  Locale,
  { title: string; eyebrow: string; heading: string; body: string; retry: string; home: string }
> = {
  en: {
    title: "Slow down a sec · Monochord",
    eyebrow: "Slow down a sec",
    heading: "That's a few too many requests in a row.",
    body: "The per-visitor rate limit just kicked in. It usually clears in under a minute, so try again shortly.",
    retry: "Try again",
    home: "Back to home",
  },
  fr: {
    title: "Doucement · Monochord",
    eyebrow: "Doucement",
    heading: "Un peu trop de requêtes d'affilée.",
    body: "La limite par visiteur vient de se déclencher. Elle se lève en général en moins d'une minute : réessaie dans un instant.",
    retry: "Réessayer",
    home: "Retour à l'accueil",
  },
};

function rateLimitedResponse(locale: Locale): NextResponse {
  const c = RATE_LIMIT_COPY[locale];
  const body = `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${c.title}</title>
<style>
  :root { color-scheme: light dark; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    background: #fafafa;
    color: #18181b;
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }
  @media (prefers-color-scheme: dark) {
    body { background: #0a0a0a; color: #fafafa; }
    p, .eyebrow { color: #a3a3a3; }
    .btn { background: #fafafa; color: #0a0a0a; }
    .btn.outline { background: transparent; color: #fafafa; border-color: #3f3f46; }
  }
  main { max-width: 640px; width: 100%; display: flex; flex-direction: column; gap: 24px; }
  .eyebrow { font-size: 14px; letter-spacing: 1.5px; text-transform: uppercase; color: #52525b; }
  h1 { font-size: clamp(28px, 5vw, 40px); line-height: 1.1; margin: 0; letter-spacing: -0.5px; }
  p { margin: 0; color: #52525b; line-height: 1.5; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .btn {
    display: inline-flex; align-items: center; min-height: 44px; padding: 0 16px;
    border-radius: 8px; text-decoration: none; font-size: 14px; cursor: pointer;
    border: 1px solid transparent; background: #18181b; color: #fafafa;
  }
  .btn.outline { background: transparent; color: #18181b; border-color: #d4d4d8; }
</style>
</head>
<body>
<main>
  <p class="eyebrow">${c.eyebrow}</p>
  <h1>${c.heading}</h1>
  <p>${c.body}</p>
  <div class="actions">
    <button class="btn" onclick="location.reload()">${c.retry}</button>
    <a class="btn outline" href="/">${c.home}</a>
  </div>
</main>
</body>
</html>`;
  return new NextResponse(body, {
    status: 429,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Retry-After": "60",
    },
  });
}

export const config = {
  // Skip Next internals, static assets and the cover / artist-image
  // lookups (a grid page fires dozens of those; each route carries its
  // own per-IP limiter in lib/rate-limit.ts), and the owner's uploaded
  // pictures (/media/<id>: static files, cached a year), and the converted
  // covers and photos (/img: disk reads; misses are rate-limited there).
  matcher: [
    "/((?!_next/static|_next/image|_next/data|icon.svg|robots.txt|sitemap.xml|api/album-cover|api/artist-image|media/|img).*)",
  ],
};
