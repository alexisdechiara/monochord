// Run with: npm run test:unit   (node --test, native TypeScript)
//
// Static guard: every server action under app/(app) must check the
// owner before doing anything else. The setup wizard's actions
// (app/(auth)/setup) are deliberately open: they create the owner.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

function actionFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...actionFiles(p));
    else if (/\.(ts|tsx)$/.test(name) && /^\s*["']use server["']/.test(readFileSync(p, "utf8"))) {
      out.push(p);
    }
  }
  return out;
}

test("every owner server action calls requireOwner() or ownerToken() first", () => {
  const files = actionFiles(path.join(process.cwd(), "app", "(app)"));
  assert.ok(files.length > 0, "no server action file found");
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    const exported = [...src.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g)];
    assert.ok(exported.length > 0, `${file}: no exported action`);
    for (const [, name, body] of exported) {
      const firstStatement = body.trim().split("\n")[0];
      assert.match(
        firstStatement,
        /await (requireOwner|ownerToken)\(\)/,
        `${path.relative(process.cwd(), file)}: ${name}() must start with requireOwner() / ownerToken()`,
      );
    }
  }
});
