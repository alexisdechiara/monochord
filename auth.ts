import NextAuth, { CredentialsSignin, type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import MusicBrainz from "@/lib/auth/musicbrainz";
import { isOwnerName } from "@/lib/owner-name";
import { ensureInstanceEnv, isSetByEnv, saveInstanceConfig } from "@/lib/instance-config";
import { looksLikeLbToken } from "@/lib/instance-config-core";
import { validateLbToken } from "@/lib/clients/listenbrainz";
import { checkRateLimit } from "@/lib/rate-limit";

/**
 * Token sign-in failures. `code` ends up in the /login URL, so it names
 * the kind of failure only, never the token.
 */
export class TokenSignInError extends CredentialsSignin {
  constructor(code: "invalid" | "not_owner" | "unreachable" | "rate_limited") {
    super();
    this.code = code;
  }
}

/**
 * Whether the MetaBrainz sign-in (MusicBrainz OAuth app) is configured.
 * Environment only: the app's callback URL is tied to this instance's
 * domain, so whoever deploys it registers the app. When it is set, the
 * owner signs in with the MetaBrainz redirect; otherwise by pasting their
 * ListenBrainz token.
 */
export function musicBrainzSignInEnabled(): boolean {
  return !!(process.env.AUTH_MUSICBRAINZ_ID?.trim() && process.env.AUTH_MUSICBRAINZ_SECRET?.trim());
}

/**
 * Token sign-in: ListenBrainz tells us whose token it is
 * (`/1/validate-token`); any other account is refused. When
 * `LISTENBRAINZ_TOKEN` doesn't pin the token, a newer valid one replaces
 * the stored one, so a token regenerated on ListenBrainz keeps loves and
 * deletions working.
 */
const listenBrainzToken = Credentials({
  id: "listenbrainz",
  name: "ListenBrainz",
  credentials: { token: { type: "password" } },
  async authorize(credentials, request) {
    const token = typeof credentials?.token === "string" ? credentials.token.trim() : "";
    if (!looksLikeLbToken(token)) throw new TokenSignInError("invalid");
    const limit = await checkRateLimit("auth", request);
    if (!limit.ok) throw new TokenSignInError("rate_limited");
    const check = await validateLbToken(token);
    if (check.status === "unreachable") throw new TokenSignInError("unreachable");
    if (check.status === "invalid") throw new TokenSignInError("invalid");
    if (!isOwnerName(check.userName, process.env.OWNER_USERNAME)) {
      throw new TokenSignInError("not_owner");
    }
    if (!isSetByEnv("LISTENBRAINZ_TOKEN") && process.env.LISTENBRAINZ_TOKEN !== token) {
      try {
        saveInstanceConfig({ lbToken: token });
      } catch (err) {
        console.warn("[auth] couldn't store the new ListenBrainz token:", err);
      }
    }
    return { id: check.userName, name: check.userName };
  },
});

function authConfig(): NextAuthConfig {
  // Fills AUTH_SECRET and the owner from DATA_DIR/instance.json when the
  // environment doesn't set them (the secret is generated on first run).
  ensureInstanceEnv();
  return {
    secret: process.env.AUTH_SECRET,
    // Always behind a reverse proxy (Docker): trust its Host header.
    trustHost: true,
    providers: musicBrainzSignInEnabled()
      ? [
          MusicBrainz({
            clientId: process.env.AUTH_MUSICBRAINZ_ID,
            clientSecret: process.env.AUTH_MUSICBRAINZ_SECRET,
          }),
        ]
      : [listenBrainzToken],
    callbacks: {
      async signIn({ account, profile }) {
        // The token provider already checked the owner in authorize().
        if (account?.provider === "listenbrainz") return true;
        const name =
          profile && "sub" in profile && typeof profile.sub === "string"
            ? profile.sub.trim()
            : null;
        // MetaBrainz sign-in needs OWNER_USERNAME (the setup wizard
        // insists on it): MusicBrainz can't tell us who created the OAuth
        // app, so the environment names the one account allowed in.
        return isOwnerName(name, process.env.OWNER_USERNAME) ? true : "/login?error=NotOwner";
      },
      async jwt({ token, user, profile }) {
        if (profile && "sub" in profile && typeof profile.sub === "string") {
          token.mbUsername = profile.sub;
        } else if (user?.name) {
          token.mbUsername = user.name;
        }
        return token;
      },
      async session({ session, token }) {
        if (typeof token.mbUsername === "string") {
          session.user.mbUsername = token.mbUsername;
        }
        // Lets client islands decide whether to show owner-only controls.
        // The server actions check again with requireOwner().
        session.user.isOwner = isOwnerName(token.mbUsername, process.env.OWNER_USERNAME);
        return session;
      },
    },
    pages: {
      signIn: "/login",
      // Auth.js errors land on /login?error=<code>, which explains them.
      error: "/login",
    },
  };
}

export const { handlers, signIn, signOut, auth } = NextAuth(() => authConfig());
