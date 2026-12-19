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
- The hero picture is drawn in HTML (`components/app-mock.tsx`), its numbers are invented.

## Deploy

Hosted on Vercel (project `monochord`, root directory `site`, https://monochord-music.vercel.app): every push to `main` that touches `site/` redeploys it. The canonical URL is `SITE_URL` (set on the Vercel project), else Vercel's `VERCEL_PROJECT_PRODUCTION_URL`. Any other static host can serve `out/`.
