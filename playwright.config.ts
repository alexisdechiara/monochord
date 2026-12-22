import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * Smoke-test config for Monochord. The same suite is meant to run in
 * three places:
 *
 *   1. Locally during a normal `npm run e2e` — `webServer` block below
 *      builds + boots `next start` against a fresh `.next` and tears
 *      it down on exit.
 *   2. From the CI workflow at `.github/workflows/e2e.yml` against the
 *      same locally-built stack.
 *   3. Against an arbitrary deployment via
 *      `E2E_BASE_URL=https://… npm run e2e`. The webServer block is
 *      skipped automatically when that env var is set.
 *
 * Why webpack and not turbopack for the local build: this matches our
 * `npm run build` toolchain (the production pipeline) and keeps the
 * test stack identical to what users see post-deploy.
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const isExternal = process.env.E2E_BASE_URL !== undefined;
// `E2E_LIVE=1` runs the local build against the real ListenBrainz and
// MusicBrainz. By default they are replaced by tests/stand-in/server.mjs,
// so an outage over there never turns the suite red.
const isLive = process.env.E2E_LIVE === "1";
const STAND_IN = "http://127.0.0.1:4010";

export default defineConfig({
  testDir: "./tests/e2e",
  // Smoke tests are intentionally tiny — fail fast.
  timeout: 30_000,
  expect: { timeout: 10_000 },
  // Pictures still come from third parties (archive.org, Wikimedia…).
  // Two retries soak up transient noise without masking a real
  // regression (a test is expected to land green on the first retry).
  retries: process.env.CI ? 2 : 0,
  // Smoke suite is small; running serial keeps console output
  // readable when something fails.
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI
    ? [["github"], ["list"]]
    : [["list"]],
  use: {
    baseURL,
    // Chromium-only by default — adding webkit/firefox doubles the
    // CI time and the bugs we'd catch are mostly app-level, not
    // engine-level. Re-evaluate if we ever land iOS-Safari-specific
    // CSS.
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  // Skip the local web server entirely when running against an
  // already-deployed URL.
  webServer: isExternal
    ? undefined
    : [
        ...(isLive
          ? []
          : [
              {
                command: "node tests/stand-in/server.mjs",
                url: `${STAND_IN}/__log`,
                reuseExistingServer: !process.env.CI,
              },
            ]),
        {
          command: "npm run build && npm start",
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
          env: isLive
            ? {}
            : {
                LISTENBRAINZ_API_URL: STAND_IN,
                LISTENBRAINZ_LABS_API_URL: `${STAND_IN}/labs`,
                MUSICBRAINZ_API_URL: STAND_IN,
                // Not a real token: the stand-in takes any.
                LISTENBRAINZ_TOKEN: "00000000-0000-4000-a000-000000000000",
                // Its own folder: invented listens never mix with a
                // developer's real history in .data.
                DATA_DIR: path.resolve(".data/e2e"),
              },
        },
      ],
});
