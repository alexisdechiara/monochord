import type { Metadata } from "next";
import Link from "next/link";
import { siteUrl } from "@/lib/links";

export const metadata: Metadata = {
  title: "Monochord",
  robots: { index: false },
  alternates: { canonical: `${siteUrl()}/en/` },
};

// A static site can't read Accept-Language: the browser picks the
// language, and English is the fallback without JavaScript.
const PICK_LANGUAGE = `(function(){var l=(navigator.languages||[navigator.language||""]).map(function(x){return String(x).slice(0,2).toLowerCase()});var fr=l.indexOf("fr"),en=l.indexOf("en");location.replace(fr!==-1&&(en===-1||fr<en)?"/fr/":"/en/")})();`;

export default function LanguagePicker() {
  return (
    <html lang="en">
      <head>
        <script dangerouslySetInnerHTML={{ __html: PICK_LANGUAGE }} />
        <noscript>
          <meta httpEquiv="refresh" content="0; url=/en/" />
        </noscript>
      </head>
      <body style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}>
        <Link href="/en/">English</Link> · <Link href="/fr/">Français</Link>
      </body>
    </html>
  );
}
