/**
 * Makes the PNG icons of the installed app (`public/icons/`) from
 * `app/icon.svg`. Run it again after changing the logo:
 *
 *   node scripts/build-app-icons.mjs
 */
import { readFileSync } from "node:fs";
import sharp from "sharp";

const svg = readFileSync("app/icon.svg", "utf8");
const png = (source, size, file) =>
  sharp(Buffer.from(source), { density: (72 * size) / 64 })
    .resize(size, size)
    .png({ compressionLevel: 9, palette: true })
    .toFile(`public/icons/${file}`);

// Phones cut a "maskable" icon into their own shape: the tile fills the
// whole square and the mark stays inside the central circle (80% wide).
const maskable = svg
  .replace(' rx="14"', "")
  .replace(/(<rect[^>]*>)([\s\S]*)(<\/svg>)/, '$1<g transform="translate(32 32) scale(.84) translate(-32 -30.5)">$2</g>$3');

await Promise.all([
  png(svg, 192, "icon-192.png"),
  png(svg, 512, "icon-512.png"),
  png(maskable, 512, "icon-maskable-512.png"),
]);
