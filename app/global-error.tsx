"use client";

/**
 * Last-resort error boundary. Catches errors that bubble out of the
 * root layout itself — font loading, theme provider, anything inside
 * `<Providers>` — that `app/(app)/error.tsx` can't reach because they
 * happen above the (app) route group.
 *
 * Per Next docs this file MUST render its own `<html>` + `<body>`,
 * because the surrounding root layout has already failed by the time
 * we render. We deliberately keep it minimal — no Tailwind classes,
 * no theme tokens, no fancy fonts — so it can render even if the
 * problem is in our styling pipeline itself.
 */

// The next-intl provider lives in the root layout, which has failed by
// the time this renders, so the two supported languages are inlined
// here and picked from the browser language.
const COPY = {
  en: {
    title: "Something broke at the root.",
    body: "Monochord hit an error before the page could render. Try reloading; if it keeps happening,",
    issue: "file an issue",
    reference: "Reference:",
    retry: "Try again",
  },
  fr: {
    title: "Quelque chose a cassé à la racine.",
    body: "Monochord a rencontré une erreur avant d'afficher la page. Recharge la page ; si ça continue,",
    issue: "signale le problème",
    reference: "Référence :",
    retry: "Réessayer",
  },
} as const;

function pickLocale(): keyof typeof COPY {
  if (typeof navigator === "undefined") return "en";
  return navigator.language?.toLowerCase().startsWith("fr") ? "fr" : "en";
}

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const locale = pickLocale();
  const t = COPY[locale];
  return (
    <html lang={locale}>
      <body
        style={{
          fontFamily: "system-ui, -apple-system, sans-serif",
          margin: 0,
          minHeight: "100vh",
          background: "#fafafa",
          color: "#18181b",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "1.5rem",
        }}
      >
        <main style={{ maxWidth: "32rem", textAlign: "center" }}>
          <h1 style={{ fontSize: "1.875rem", marginBottom: "0.75rem" }}>
            {t.title}
          </h1>
          <p
            style={{
              color: "#52525b",
              lineHeight: 1.55,
              marginBottom: "1.5rem",
            }}
          >
            {t.body}{" "}
            <a
              href="https://github.com/alexisdechiara/monochord/issues"
              style={{ color: "#18181b", textDecoration: "underline" }}
            >
              {t.issue}
            </a>
            .
          </p>
          {error.digest && (
            <p
              style={{
                color: "#71717a",
                fontSize: "0.8125rem",
                marginBottom: "1.5rem",
              }}
            >
              {t.reference} <code>{error.digest}</code>
            </p>
          )}
          <button
            onClick={() => reset()}
            type="button"
            style={{
              // Literal colors on purpose: globals.css may not have
              // loaded when the root layout fails.
              background: "#18181b",
              color: "white",
              border: "none",
              padding: "0.6rem 1.25rem",
              borderRadius: "0.5rem",
              fontSize: "0.95rem",
              fontWeight: 600,
              cursor: "pointer",
              minHeight: "44px",
            }}
          >
            {t.retry}
          </button>
        </main>
      </body>
    </html>
  );
}
