# Monochord showcase site

The public page that presents Monochord (features, self-hosting, FAQ), in English and French. Same stack as the app: Next.js 16 (App Router), Tailwind CSS v4 and next-intl, exported as plain static files.

```bash
cd site
npm install
npm run dev     # http://localhost:3100
npm run build   # static files in site/out
```

- `/` picks `/en/` or `/fr/` from the browser's languages (English without JavaScript).
- Copy lives in `messages/en.json` and `messages/fr.json`; add every key to both.
- `SITE_URL` (read at build time, else Vercel's production URL) sets the canonical links and the share image URL.
- The pieces of the app on the page are drawn in HTML and SVG (`components/app-mock.tsx`, `galaxies.tsx`, `cover.tsx`): their numbers and sleeves are invented, and they follow the visitor's colour scheme.
- "Try a colour" sets `data-theme` on `<html>`; the colours are in `app/globals.css`, named after the app's presets (`lib/theme.ts`).

## Deploy

Hosted on Vercel (project `monochord`, root directory `site`, https://monochord-music.vercel.app): every push to `main` that touches `site/` redeploys it. The canonical URL is `SITE_URL` (set on the Vercel project), else Vercel's `VERCEL_PROJECT_PRODUCTION_URL`. Any other static host can serve `out/`.
