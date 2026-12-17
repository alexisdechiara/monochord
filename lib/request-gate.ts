/**
 * What the proxy (`proxy.ts`) does with a request, decided from plain
 * values so the rules are unit-tested. Pure: no `next/server`.
 *
 * Every request that isn't refused lands in a rate-limit bucket:
 * prefetches and RSC navigations get their own, larger budget instead
 * of none (those headers are trivial to forge), and link-preview
 * crawlers get a small one instead of a free pass.
 */

/** AI-training and SEO-scraper user agents: refused with a 403. */
export const BLOCKED_UA =
  /(GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|Claude-Web|anthropic-ai|CCBot|PerplexityBot|Google-Extended|Applebot-Extended|Bytespider|Amazonbot|Meta-ExternalAgent|DuckAssistBot|Diffbot|AhrefsBot|SemrushBot|MJ12bot|DotBot|PetalBot|DataForSeoBot|BLEXBot|SeekportBot|Barkrowler)/i;

/** Link-preview crawlers. Mirrors the preview allow rule in `app/robots.ts`. */
export const ALLOWLIST_UA =
  /(facebookexternalhit|Facebot|Twitterbot|LinkedInBot|Slackbot-LinkExpanding|Slackbot|Slack-ImgProxy|Discordbot|Bluesky Cardyb|Mastodon|WhatsApp|TelegramBot|Pinterest|redditbot|Applebot|SkypeUriPreview)/i;

export type GateBucket = "page" | "nav" | "preview";

export type GateDecision =
  | { kind: "block" }
  | { kind: "notFound" }
  | { kind: "setup" }
  | { kind: "limit"; bucket: GateBucket };

export interface GateInput {
  ua: string;
  pathname: string;
  /** Sent `Next-Router-Prefetch: 1`, `RSC: 1` or `Purpose: prefetch`. */
  isPrefetch: boolean;
  /** An owner is known (`isInstanceConfigured()`). */
  configured: boolean;
  /** `isMalformedEntityPath(pathname)`. */
  malformed: boolean;
}

export function classifyRequest(input: GateInput): GateDecision {
  // Checked first, so "Applebot-Extended" is refused even though the
  // preview list contains "Applebot".
  if (BLOCKED_UA.test(input.ua)) return { kind: "block" };
  if (input.malformed) return { kind: "notFound" };
  // Previews always unfurl, even on an instance that isn't set up yet.
  if (ALLOWLIST_UA.test(input.ua)) return { kind: "limit", bucket: "preview" };
  if (
    !input.configured &&
    !input.pathname.startsWith("/setup") &&
    !input.pathname.startsWith("/api/")
  ) {
    return { kind: "setup" };
  }
  return { kind: "limit", bucket: input.isPrefetch ? "nav" : "page" };
}
