import type { BrowserContext } from "@playwright/test";
import { encode } from "@auth/core/jwt";

/**
 * Signs the browser context in as the instance owner without going
 * through MusicBrainz or ListenBrainz: it mints the same encrypted
 * session cookie Auth.js would set, with the server's AUTH_SECRET.
 *
 * Only possible when the test run knows that secret and the owner's
 * name (CI sets both). Returns false otherwise, so specs can skip.
 */
export async function signInAsOwner(context: BrowserContext, baseURL: string): Promise<boolean> {
  const secret = process.env.AUTH_SECRET;
  const owner = process.env.OWNER_USERNAME;
  if (!secret || !owner) return false;
  const url = new URL(baseURL);
  const secure = url.protocol === "https:";
  const name = secure ? "__Secure-authjs.session-token" : "authjs.session-token";
  const value = await encode({
    token: { name: owner, sub: owner, mbUsername: owner },
    secret,
    salt: name,
  });
  await context.addCookies([
    { name, value, domain: url.hostname, path: "/", httpOnly: true, secure, sameSite: "Lax" },
  ]);
  return true;
}
