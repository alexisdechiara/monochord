---
paths:
  - "app/**/admin/**"
  - "app/**/welcome/**"
  - "app/**/login/**"
  - "app/**/setup/**"
  - "app/layout.tsx"
  - "app/manifest.ts"
  - "app/globals.css"
  - "auth.ts"
  - "lib/theme*"
  - "lib/color.ts"
  - "lib/appearance.ts"
  - "lib/password*"
  - "lib/settings.ts"
  - "lib/admin-sections.ts"
  - "lib/history-export.ts"
  - "lib/web-manifest*"
  - "components/layout/install-app.ts"
---

# Admin, sign-in, themes and installed app

## Admin space

- `/admin/*` (`app/(app)/admin/`) is owner-only: the layout redirects anyone else to `/login`, and every action in `app/(app)/admin/actions.ts` starts with `requireOwner()`. Sections are listed in `lib/admin-sections.ts`; the header shows a "Customize" button to the owner only (client island on `session.user.isOwner`).
- Settings the owner edits live in the `settings` table, read with `getSetting(key, zodSchema, fallback)` and written with `setSetting()` (`lib/settings.ts`, memoized in memory, a bad or missing value falls back). Instance settings (time zone, default language, fanart.tv key) still go to `instance.json`; an environment variable always wins and its field is shown read-only.
- The history downloads from `/admin/export/csv` or `/admin/export/json` (owner-only route, 404 otherwise, streamed by `exportChunks()` in `lib/history-export.ts`): CSV with a BOM and formula-like cells defused, JSON in ListenBrainz's listen shape, oldest first.
- Backups download from `/admin/backups/<name>` (owner-only, file name checked against the backup pattern, 404 otherwise).
- e2e specs sign in as the owner with `signInAsOwner()` (`tests/e2e/_owner.ts`), which mints the Auth.js session cookie from `AUTH_SECRET`; they skip when it isn't set.

## Sign-in

Three Auth.js providers (`auth.ts`): `password` (owner name + `ADMIN_PASSWORD`, which holds a scrypt hash from the wizard or a value from the environment; `lib/password.ts`, rules in `lib/password-rules.ts`), `listenbrainz` (paste the token; validate-token names the account) and, when `AUTH_MUSICBRAINZ_*` is set, MetaBrainz OAuth (`profile` scope only, no MusicBrainz access token kept). `/login` shows the password form when a password exists, the other two under "Other ways to sign in".

The setup wizard proves the owner's name with the token or with MetaBrainz (on a fresh instance with no owner, the `signIn` callback lets any MetaBrainz account in so the wizard can make it the owner; it is not the owner until `instance.json` names it), then asks for the password. `OWNER_USERNAME` (or `ADMIN_USERNAME`) + `ADMIN_PASSWORD` in the environment skip the wizard.

After setup or sign-in, the owner lands once on `/welcome` (theme preset, main colour swatches, adaptive colours, then the overview layout) until `finishOnboardingAction()` sets the `onboarding.done` setting.

## Main colour and adaptive colours

The default primary is the logo violet `#9d7bff` (`MONOCHORD_ACCENT`), mirrored in `globals.css` and `DEFAULT_LIGHT` / `DEFAULT_DARK`. `<AccentSwatches>` shows `ACCENT_SWATCHES` as round dots split on the diagonal (light primary top-left, dark bottom-right, from `accentPreview()`). The `appearance` setting (`lib/appearance.ts`) holds `adaptive`: when on, the artist page's charts use the artist's own colour (`artistChartColor()`), else `var(--primary)`.

## Themes

- A theme (`lib/theme.ts`, pure, tested in `lib/theme.test.ts`) is the shadcn colour tokens for light and dark, a radius and a font id. The owner's theme is the `theme` setting (`lib/theme-server.ts`); the root layout injects it as one `<style id="monochord-theme">` with `html:root` / `html.dark` selectors (one step more specific than `globals.css`, so stylesheet order doesn't matter; embed `.embed-theme-*` wrappers get it too). No theme saved = `globals.css` untouched.
- **Only plain colours reach that `<style>`**: every token goes through `isCssColor()` (`lib/color.ts`) in the Zod schema, again in `themeCss()`, and the save action re-validates. Never loosen that regex.
- Fonts a theme can pick are declared in `app/layout.tsx` with `preload: false` (downloaded only when used) and listed in `THEME_FONTS` / `FONT_VARIABLES`. `--font-sans` points at `--font-geist` by default.
- `deriveTheme()` builds a full theme from one accent colour and a grey tone, adjusting lightness until every pair in `CONTRAST_PAIRS` passes WCAG AA; `contrastIssues()` lists failures and the editor asks for confirmation before applying a theme that has some. Import accepts Monochord JSON or shadcn / tweakcn CSS blocks (old bare HSL triplets included).
- `?default-theme=1` (handled in `proxy.ts`: request header + cookie) shows the default look to that browser; `?default-theme=0` stops it.

## Installed app

- `app/manifest.ts` makes the site installable (language of the visitor, colours of the owner's light theme, shortcuts to the tabs that aren't hidden; pure rules in `lib/web-manifest.ts`). Icons are `public/icons/*.png`, made from `app/icon.svg` by `scripts/build-app-icons.mjs`. **No service worker on purpose**: browsers don't need one to install, and cached pages would outlive a deploy.
- `<SystemBarColor>` keeps `<meta name="theme-color">` on the page's background when the visitor switches light / dark. The header's ⋯ menu (below `md`) shows "Install the app" only when the browser fired `beforeinstallprompt` (`components/layout/install-app.ts`).
