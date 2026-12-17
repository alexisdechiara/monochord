// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  checkSettings,
  classifyConfigRead,
  envOverrides,
  looksLikeLbToken,
  parseInstanceConfig,
} from "./instance-config-core.ts";

test("parseInstanceConfig keeps only well-formed string fields", () => {
  assert.deepEqual(parseInstanceConfig("not json"), {});
  assert.deepEqual(parseInstanceConfig("[]"), {});
  assert.deepEqual(
    parseInstanceConfig(JSON.stringify({ owner: " alice ", lbToken: 3, extra: "x", timezone: "" })),
    { owner: "alice" },
  );
});

test("envOverrides maps the file onto the environment variables", () => {
  const env = envOverrides({ owner: "alice", lbToken: "t" });
  assert.equal(env.OWNER_USERNAME, "alice");
  assert.equal(env.LISTENBRAINZ_TOKEN, "t");
  assert.equal(env.FANART_API_KEY, undefined);
});

test("checkSettings accepts empty values and rejects bad ones", () => {
  assert.deepEqual(checkSettings({}), {
    ok: true,
    value: { timezone: undefined, defaultLocale: undefined, fanartKey: undefined },
  });
  assert.equal(checkSettings({ timezone: "Europe/Paris", defaultLocale: "FR" }).ok, true);
  assert.deepEqual(checkSettings({ timezone: "Mars/Olympus" }), { ok: false, error: "badTimezone" });
  assert.deepEqual(checkSettings({ defaultLocale: "de" }), { ok: false, error: "badLocale" });
  assert.deepEqual(checkSettings({ fanartKey: "a b" }), { ok: false, error: "badFanartKey" });
});

test("looksLikeLbToken wants a UUID", () => {
  assert.equal(looksLikeLbToken("0b8e0b19-0b6c-4b4a-9d5c-6b1b2c7f6e2a"), true);
  assert.equal(looksLikeLbToken("hello"), false);
  assert.equal(looksLikeLbToken(undefined), false);
});

test("classifyConfigRead: only a missing file means a fresh instance", () => {
  assert.deepEqual(classifyConfigRead({ error: { code: "ENOENT" } }), { kind: "missing" });
  assert.equal(classifyConfigRead({ error: { code: "EACCES" } }).kind, "unreadable");
  assert.equal(classifyConfigRead({ raw: "{not json" }).kind, "unreadable");
  assert.equal(classifyConfigRead({ raw: "[]" }).kind, "unreadable");
  assert.equal(classifyConfigRead({ raw: "null" }).kind, "unreadable");
  const ok = classifyConfigRead({ raw: '{"owner":"a","configuredAt":"2026-01-01"}' });
  assert.equal(ok.kind, "ok");
  assert.equal(ok.kind === "ok" && ok.config.owner, "a");
});
