// `next start` doesn't support `output: "standalone"`. Copy the static
// assets next to the standalone server (as the Dockerfile does) and run it.
import { cpSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";

const out = ".next/standalone";
if (!existsSync(`${out}/server.js`)) {
  console.error("Missing .next/standalone/server.js — run `npm run build` first.");
  process.exit(1);
}
cpSync("public", `${out}/public`, { recursive: true });
cpSync(".next/static", `${out}/.next/static`, { recursive: true });

const child = spawn(process.execPath, [`${out}/server.js`], {
  stdio: "inherit",
  env: process.env,
});
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code) => process.exit(code ?? 0));
