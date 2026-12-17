/**
 * Pure helpers for TheAudioDB artist records (no server-only, tested in
 * lib/audiodb.test.ts). The client lives in lib/clients/theaudiodb.ts.
 */

/** What Monochord keeps of a TheAudioDB artist. */
export interface AudioDbArtist {
  id: string;
  logo: string | null;
  banner: string | null;
  /** Biographies by TheAudioDB language code (EN, FR, DE…). */
  bios: Record<string, string>;
}

/** TheAudioDB's biography fields are `strBiography<CODE>`. */
const BIO_FIELD = /^strBiography([A-Z]{2})$/;

/** Longest biography shown on the artist page, cut at a sentence end. */
export const BIO_MAX_CHARS = 1200;

function httpsOrNull(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:"
      ? s.replace(/^http:/, "https:")
      : null;
  } catch {
    return null;
  }
}

/** Builds an AudioDbArtist from one raw `artists[]` entry; null if unusable. */
export function toAudioDbArtist(raw: Record<string, unknown>): AudioDbArtist | null {
  const id = typeof raw.idArtist === "string" || typeof raw.idArtist === "number"
    ? String(raw.idArtist)
    : "";
  if (!/^\d+$/.test(id)) return null;
  const bios: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    const m = BIO_FIELD.exec(key);
    if (m && typeof value === "string" && value.trim()) bios[m[1]] = value.trim();
  }
  return {
    id,
    logo: httpsOrNull(raw.strArtistLogo),
    banner: httpsOrNull(raw.strArtistBanner),
    bios,
  };
}

/** Cuts text to `max` characters at the last sentence end (or word). */
export function clipText(text: string, max = BIO_MAX_CHARS): string {
  const clean = text.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (clean.length <= max) return clean;
  const head = clean.slice(0, max);
  const sentence = Math.max(head.lastIndexOf(". "), head.lastIndexOf(".\n"));
  if (sentence > max * 0.5) return head.slice(0, sentence + 1);
  const space = head.lastIndexOf(" ");
  return `${head.slice(0, space > 0 ? space : max)}…`;
}

/**
 * The biography in the visitor's language (`fr`, `en`…), else English.
 * Returns the clipped text and its BCP 47 language, or null.
 */
export function pickAudioDbBio(
  artist: AudioDbArtist,
  lang: string,
): { text: string; lang: string } | null {
  const code = lang.slice(0, 2).toUpperCase();
  const own = artist.bios[code];
  if (own) return { text: clipText(own), lang: code.toLowerCase() };
  const en = artist.bios.EN;
  return en ? { text: clipText(en), lang: "en" } : null;
}

/** The artist's page on TheAudioDB (credit link). */
export function audioDbArtistUrl(id: string): string {
  return `https://www.theaudiodb.com/artist/${encodeURIComponent(id)}`;
}
