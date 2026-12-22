import { randomUUID } from "node:crypto";
import type { Page, Response, ConsoleMessage } from "@playwright/test";
import { expect } from "@playwright/test";

/**
 * Helpers shared across the smoke-test specs. Two main jobs:
 *
 *   1. Visit a route + assert it rendered cleanly *for our origin*.
 *      Third-party noise (gstatic favicon 404s, archive.org thumb
 *      500s, Vercel telemetry) gets logged but never fails the test —
 *      it's outside our control.
 *   2. Provide a small set of stable MBIDs to use in catalog-route
 *      smoke tests. Hard-coded on purpose: if Beatles' MBID ever 404s
 *      on MB, that's a real regression worth catching, not an
 *      arbitrary fixture failure.
 */

/** Stable canonical MBIDs picked from MusicBrainz for entity smokes. */
export const STABLE_MBIDS = {
  /** The Beatles. */
  artist: "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d",
  /** "Please Please Me" by The Beatles (release group). */
  releaseGroup: "de208292-8db5-3aed-a14a-b37a84d8c521",
  /** A specific RELEASE (1987 US CD) of "Please Please Me" — its parent
   *  release group is `releaseGroup` above. Used to exercise the
   *  /release-group/<release-id> → 308 → release-group redirect (#107). */
  release: "10ba4ca0-79aa-4e44-a315-2f663c8084bd",
  /** "Hey Jude" by The Beatles (recording). */
  recording: "da972cd2-7eb1-4b3c-8474-4562f7ba0c07",
} as const;


interface VisitResult {
  response: Response | null;
  /** Same-origin failures only (4xx/5xx + console errors). */
  ownOriginFailures: string[];
}

/**
 * Navigate to `path`, collect any same-origin response and console
 * failures along the way, and return them. Caller decides what to
 * assert — most specs use `assertCleanRoute` which is the common case.
 *
 * `expectedStatus` defaults to 200; pass 404 (or another value) for
 * routes whose entire job is to surface an error page.
 */
export async function visit(
  page: Page,
  path: string,
): Promise<VisitResult> {
  const ownOriginFailures: string[] = [];
  // Playwright's BrowserContext doesn't expose baseURL on the public
  // type, so we re-derive it from the same env-var fallback chain
  // playwright.config.ts uses. Same fallback chain everywhere keeps
  // the same-origin filter consistent across local / CI / against-
  // deployment runs.
  const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
  const baseHost = new URL(baseURL).host;
  // The top-level navigation response is asserted separately by
  // `expectedStatus` in `assertCleanRoute` — its status is the
  // *point* of the request, not a hidden failure. Track its URL
  // here so the response listener can ignore it (otherwise a
  // deliberate 404 smoke like `/this-route-does-not-exist` would
  // double-count: once for `expectedStatus`, once as a "same-
  // origin failure"). Compare on pathname, not full URL, to handle
  // any trailing-slash / query normalization Playwright does.
  const navPath = new URL(path, baseURL).pathname;

  const RESPONSE_NOISE_ALLOWLIST: RegExp[] = [];
  // Filter responses by origin matching baseURL — third-party noise
  // (gstatic favicons, archive.org cover-art thumbs, Vercel telemetry,
  // etc.) can 4xx/5xx for reasons we can't act on, so we ignore them.
  const onResponse = (resp: Response) => {
    const status = resp.status();
    if (status < 400) return;
    let host: string;
    try {
      host = new URL(resp.url()).host;
    } catch {
      return;
    }
    if (host !== baseHost) return;
    if (RESPONSE_NOISE_ALLOWLIST.some((re) => re.test(resp.url()))) return;
    // Don't double-report the navigation's own response — the
    // caller asserts its status via `expectedStatus`.
    try {
      if (new URL(resp.url()).pathname === navPath) return;
    } catch {
      // unparseable URL — fall through and report it
    }
    ownOriginFailures.push(
      `[${status}] ${resp.request().method()} ${resp.url()}`,
    );
  };

  // Browser console errors — same origin filter doesn't apply since
  // most console.error calls don't carry a URL, but we DO ignore the
  // common third-party complaints we know we can't fix (Lucide
  // image-optimization warnings, the Next.js LCP nudge, etc.). Add to
  // the allowlist below as the suite finds new noise.
  const CONSOLE_NOISE_ALLOWLIST = [
    /detected as the Largest Contentful Paint/i,
    /Image with src .* has either width or height modified/i,
    /Download the React DevTools/i,
    // 4xx/5xx without URLs — Chromium strips the URL on the
    // console.error log line, so we can't tell same- from cross-
    // origin here. Same-origin failures are already caught with
    // their URLs by the `onResponse` listener above; anything that
    // surfaces here without a URL is necessarily third-party noise
    // (cover-art-archive thumb 500s, archive.org 404s, gstatic
    // favicons, ListenBrainz hiccups, etc.). Cover 4xx + 5xx.
    /Failed to load resource: the server responded with a status of [45]\d\d/i,
    // net::ERR_* — Chromium emits these for transport-level failures
    // (TLS handshake, DNS, connection reset). The CI server runs
    // plain HTTP on localhost, so any net::ERR_SSL_*, net::ERR_CERT_*,
    // or net::ERR_NAME_NOT_RESOLVED is necessarily a cross-origin
    // upstream (cover-art-archive, archive.org, etc.) and outside
    // our control. Same root-cause-bucket as the 4xx/5xx allowlist
    // above.
    /Failed to load resource: net::ERR_/i,
    // useParachordPresence opens ws://127.0.0.1:9876 to detect the
    // desktop app. In CI (or any non-developer environment) the WS
    // refuses, Chromium logs it at error level, and we'd flag a
    // false-positive on every page that mounts a play button. Real
    // browsers do the same in production for users without
    // Parachord-desktop installed; the hook's onclose handler keeps
    // the UX correct and the visual presence-state false.
    /WebSocket connection to 'ws:\/\/127\.0\.0\.1:9876.*ERR_CONNECTION_REFUSED/,
    // Same root cause as above when chrome can't even attempt the
    // handshake (e.g. when MV3 service-worker context blocks the
    // WS API entirely). Emitted differently across browser builds.
    /Failed to construct 'WebSocket'.*ws:\/\/127\.0\.0\.1:9876/,
    // React #441 = "An error occurred in the Server Components render".
    // On the live-data catalog pages (artist / release-group / recording)
    // a Suspense'd child section (discography, similar artists, listener
    // stats, reviews) fetches MusicBrainz/ListenBrainz, and when an
    // upstream is briefly slow or rate-limiting, that child throws, the
    // error boundary catches it, and React logs #441 on the client — even
    // though the hero/main content rendered fine. This flaked the smoke
    // suite red on ~monthly intervals (always on a slow-upstream window,
    // same bucket as the cover-art 5xx / LB-hiccup noise above). The
    // `expectedText` assertion still guards that the page actually
    // rendered its entity, so a *fully* broken page (hero throws → no
    // expected text) still fails. The residual gap — a code bug that
    // throws only inside a streamed child while the hero renders — is
    // caught by the broader test run; here we trade it for not reding the
    // suite on a transient upstream blip.
    /Minified React error #441/,
  ];
  const onConsole = (msg: ConsoleMessage) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (CONSOLE_NOISE_ALLOWLIST.some((re) => re.test(text))) return;
    ownOriginFailures.push(`[console.error] ${text}`);
  };

  page.on("response", onResponse);
  page.on("console", onConsole);
  // Each visit is its own visitor for the per-IP rate limits: the suite
  // loads in one minute what a person browses in ten.
  await page.setExtraHTTPHeaders({ "X-Forwarded-For": `e2e-${randomUUID()}` });
  const response = await page
    .goto(path, { waitUntil: "domcontentloaded" })
    .catch(() => null);
  // Give late-firing requests + console errors a chance to surface
  // before assertions run, but cap the wait so the suite stays fast.
  await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
  page.off("response", onResponse);
  page.off("console", onConsole);
  return { response, ownOriginFailures };
}

/**
 * Common smoke assertion: route loads, returns the expected status,
 * page text contains a substring, and nothing same-origin 4xx/5xx'd
 * along the way.
 */
export async function assertCleanRoute(
  page: Page,
  path: string,
  opts: {
    expectedStatus?: number;
    expectedText?: string | RegExp;
  } = {},
): Promise<void> {
  const { response, ownOriginFailures } = await visit(page, path);
  expect(response, `no response for ${path}`).not.toBeNull();
  const status = response!.status();
  const expected = opts.expectedStatus ?? 200;
  expect(status, `${path} returned ${status}`).toBe(expected);
  if (opts.expectedText) {
    await expect(
      page.locator("body"),
      `${path} body missing expected content`,
    ).toContainText(opts.expectedText);
  }
  expect(
    ownOriginFailures,
    `${path} had same-origin failures:\n  ${ownOriginFailures.join("\n  ")}`,
  ).toEqual([]);
}

/**
 * Wait until React has moved every streamed part into place. Until then
 * the HTML holds a second, hidden copy of it, and on a slow runner a
 * locator can match both.
 */
export async function streamed(page: Page): Promise<void> {
  await expect(page.locator('div[hidden][id^="S:"]')).toHaveCount(0);
}
