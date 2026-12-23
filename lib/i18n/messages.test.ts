import { test } from "node:test";
import assert from "node:assert/strict";
import en from "../../messages/en.json" with { type: "json" };
import fr from "../../messages/fr.json" with { type: "json" };
import enVisitor from "../../messages/en.visitor.json" with { type: "json" };
import frVisitor from "../../messages/fr.visitor.json" with { type: "json" };
import { withVisitorVoice } from "./visitor-voice.ts";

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

/** Leaves of a message tree, as `key.path` → text. */
const texts = (tree: unknown) =>
  new Map(
    keys(tree).map((k) => [k, k.split(".").reduce<unknown>((o, part) => (o as Record<string, unknown>)[part], tree) as string]),
  );

test("the visitor messages replace existing ones, the same in both languages", () => {
  assert.deepEqual(keys(enVisitor).sort(), keys(frVisitor).sort());
  const base = new Set(keys(en));
  assert.deepEqual(keys(enVisitor).filter((k) => !base.has(k)), []);
  for (const [locale, messages] of [["en", enVisitor], ["fr", frVisitor]] as const) {
    const empty = [...texts(messages)].filter(([, text]) => !text.trim());
    assert.deepEqual(empty, [], `empty visitor messages in ${locale}`);
  }
});

test("a visitor is never told the owner's listening is theirs", () => {
  // Read by the owner only, or really about whoever is reading.
  const spared = /^(Admin|Welcome|Setup|Login|Errors|DataWarning|Actions|Upstream|Share|Listens\.ask)\b|^Relations\.noWebgl$/;
  const owned = {
    en: /\byours?\b|\byou\b/i,
    fr: /(^|[^\p{L}])(toi|ton|ta|tes|tu|t[’'])(?![\p{L}])/iu,
  };
  for (const [locale, base, visitor] of [["en", en, enVisitor], ["fr", fr, frVisitor]] as const) {
    const left = [...texts(withVisitorVoice(base, visitor))].filter(([k, text]) => !spared.test(k) && owned[locale].test(text));
    assert.deepEqual(left, [], `still speaks to the owner in ${locale}`);
  }
});

test("the visitor voice leaves the rest and the original untouched", () => {
  const base = { A: { x: "your x", y: "y" }, B: "b" };
  assert.deepEqual(withVisitorVoice(base, { A: { x: "their x" } }), { A: { x: "their x", y: "y" }, B: "b" });
  assert.equal(base.A.x, "your x");
});
