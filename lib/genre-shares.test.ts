// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { genreShares } from "./genre-shares.ts";

test("sums hours, keeps the top genres and groups the rest", () => {
  const e = (genre: string, hour: number, listen_count: number) => ({ genre, hour, listen_count });
  const shares = genreShares([e("pop", 1, 3), e("pop", 2, 3), e("folk", 1, 2), e("rap", 3, 1), e("jazz", 4, 1)], 2);
  assert.deepEqual(shares.map((s) => [s.genre, s.share, s.other]), [
    ["pop", 0.6, false],
    ["folk", 0.2, false],
    ["", 0.2, true],
  ]);
  assert.deepEqual(genreShares([]), []);
});
