import { test } from "node:test";
import assert from "node:assert/strict";
import { cachedRedirect, noMatchUrl, uncachedRedirect } from "./lookup-redirect.ts";

test("same-origin redirects keep a relative Location", () => {
  // Behind a reverse proxy, request.url carries the bind address
  // (0.0.0.0:3000); an absolute Location built from it is unreachable.
  assert.equal(cachedRedirect("/artist/x", { matched: true }).headers.get("Location"), "/artist/x");
  assert.equal(uncachedRedirect("/").headers.get("Location"), "/");
});

test("no-match fallback goes home or to a MusicBrainz search", () => {
  assert.equal(noMatchUrl("artist", ""), "/");
  const u = new URL(noMatchUrl("release_group", "Please Please Me"));
  assert.equal(u.origin, "https://musicbrainz.org");
  assert.equal(u.searchParams.get("type"), "release_group");
  assert.equal(u.searchParams.get("query"), "Please Please Me");
});

test("router prefetches of lookup links are skipped without a lookup", async () => {
  const { isRouterPrefetch, skipPrefetch } = await import("./lookup-redirect.ts");
  const prefetch = new Request("http://x/artist/lookup?name=a", {
    headers: { "next-router-prefetch": "1", rsc: "1" },
  });
  assert.equal(isRouterPrefetch(prefetch), true);
  assert.equal(isRouterPrefetch(new Request("http://x/artist/lookup?name=a")), false);
  const res = skipPrefetch();
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("Location"), null);
  assert.match(res.headers.get("Cache-Control") ?? "", /no-store/);
});
