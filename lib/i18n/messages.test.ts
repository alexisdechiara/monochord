import { test } from "node:test";
import assert from "node:assert/strict";
import en from "../../messages/en.json" with { type: "json" };
import fr from "../../messages/fr.json" with { type: "json" };

function keys(obj: unknown, prefix = ""): string[] {
  if (typeof obj !== "object" || obj === null) return [prefix];
  return Object.entries(obj).flatMap(([k, v]) =>
    keys(v, prefix ? `${prefix}.${k}` : k),
  );
}

test("en and fr messages define exactly the same keys", () => {
  const enKeys = new Set(keys(en));
  const frKeys = new Set(keys(fr));
  const missingInFr = [...enKeys].filter((k) => !frKeys.has(k));
  const missingInEn = [...frKeys].filter((k) => !enKeys.has(k));
  assert.deepEqual(missingInFr, [], "keys missing in fr.json");
  assert.deepEqual(missingInEn, [], "keys missing in en.json");
});

test("no message is left empty", () => {
  for (const [name, messages] of [["en", en], ["fr", fr]] as const) {
    const empty = keys(messages).filter((k) => {
      const value = k.split(".").reduce<unknown>(
        (o, part) => (o as Record<string, unknown>)[part],
        messages,
      );
      return typeof value === "string" && value.trim() === "";
    });
    assert.deepEqual(empty, [], `empty messages in ${name}.json`);
  }
});
