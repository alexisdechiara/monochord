import { test } from "node:test";
import assert from "node:assert/strict";
import { keyedLookup, type KeyedLookup } from "./keyed-lookup.ts";

interface Track {
  name: string;
}

function harness(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const kept = new Map<string, number | undefined>();
  const asked: string[][] = [];
  const known: Record<string, Track> = { a: { name: "A" }, b: { name: "B" }, c: { name: "C" } };
  const base = {
    store: {
      mget: async (keys: string[]) => keys.map((k) => data.get(k) ?? null),
      set: async (key: string, value: string, opts?: { ex?: number }) => {
        data.set(key, value);
        kept.set(key, opts?.ex);
      },
    },
    batch: 2,
    revive: (raw: unknown) => (typeof (raw as Track)?.name === "string" ? (raw as Track) : null),
    keepSeconds: (value: Track | null) => (value ? 1_000 : 10),
    load: async (keys: string[]) => {
      asked.push(keys);
      return new Map(keys.flatMap((k) => (known[k] ? [[k, known[k]] as const] : [])));
    },
  };
  const run = (keys: string[], over: Partial<KeyedLookup<Track>> = {}) => keyedLookup<Track>({ ...base, keys, ...over });
  return { run, asked, data, kept };
}

test("asks in batches, once per key, then never again", async () => {
  const h = harness();
  assert.deepEqual([...(await h.run(["a", "b", "a", "c"]))], [["a", { name: "A" }], ["b", { name: "B" }], ["c", { name: "C" }]]);
  assert.deepEqual(h.asked, [["a", "b"], ["c"]]);
  assert.equal((await h.run(["c", "a", "b"])).size, 3);
  assert.equal(h.asked.length, 2);
});

test("a new key at the top of the list only costs that key", async () => {
  const h = harness();
  await h.run(["b", "c"]);
  await h.run(["a", "b", "c"]);
  assert.deepEqual(h.asked, [["b", "c"], ["a"]]);
});

test("a key the service doesn't know is remembered for a shorter time", async () => {
  const h = harness();
  assert.equal((await h.run(["a", "zzz"])).has("zzz"), false);
  assert.deepEqual([h.kept.get("a"), h.kept.get("zzz")], [1_000, 10]);
  await h.run(["zzz"]);
  assert.equal(h.asked.length, 1);
});

test("a failed batch loses only its keys, and they are asked for again", async () => {
  const h = harness();
  const flaky = async (keys: string[]) => {
    if (keys.includes("c")) throw new Error("no answer");
    return new Map(keys.map((k) => [k, { name: k.toUpperCase() }] as const));
  };
  assert.deepEqual([...(await h.run(["a", "b", "c"], { load: flaky })).keys()], ["a", "b"]);
  assert.equal(h.data.has("c"), false);
  assert.deepEqual([...(await h.run(["a", "b", "c"])).keys()], ["a", "b", "c"]);
  assert.deepEqual(h.asked, [["c"]]);
});

test("a stored value that no longer reads as one, or a store that fails, is just a miss", async () => {
  const h = harness({ a: "{not json", b: JSON.stringify({ title: "old shape" }) });
  assert.deepEqual([...(await h.run(["a", "b"])).values()], [{ name: "A" }, { name: "B" }]);
  const broken = {
    mget: async () => {
      throw new Error("database is locked");
    },
    set: async () => {
      throw new Error("database is locked");
    },
  };
  assert.equal((await h.run(["a", "c"], { store: broken })).size, 2);
});
