// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { checkOwner, isOwnerName } from "./owner-name.ts";
import { selectLbToken } from "./lb-token-policy.ts";

test("isOwnerName compares MusicBrainz usernames case-insensitively", () => {
  assert.equal(isOwnerName("Alice", "alice"), true);
  assert.equal(isOwnerName(" alice ", "Alice"), true);
  assert.equal(isOwnerName("bob", "alice"), false);
  assert.equal(isOwnerName(null, "alice"), false);
  assert.equal(isOwnerName("", "alice"), false);
});

test("checkOwner refuses visitors and other accounts", () => {
  assert.deepEqual(checkOwner(null, "alice"), { ok: false, error: "signedOut" });
  assert.deepEqual(checkOwner("bob", "alice"), { ok: false, error: "notOwner" });
  assert.deepEqual(checkOwner("ALICE", "alice"), { ok: true, owner: "alice" });
});

test("the server token is only handed out to the owner", () => {
  assert.equal(selectLbToken({ viewerIsOwner: false, serverToken: "secret" }), null);
  assert.equal(selectLbToken({ viewerIsOwner: true, serverToken: "secret" }), "secret");
  assert.equal(selectLbToken({ viewerIsOwner: true, serverToken: "  " }), null);
  assert.equal(selectLbToken({ viewerIsOwner: true, serverToken: undefined }), null);
});
