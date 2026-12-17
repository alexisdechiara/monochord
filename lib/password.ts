/**
 * Owner password: scrypt hashes (node:crypto, no dependency) and the
 * rules a new password must meet. Pure and unit-tested; no `server-only`
 * so `node --test` can load it.
 *
 * Stored form: `scrypt$<N>$<r>$<p>$<salt b64url>$<hash b64url>`.
 * `ADMIN_PASSWORD` may hold that form or the password itself.
 */
import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";

import { PASSWORD_MAX } from "./password-rules.ts";

export { PASSWORD_MIN, PASSWORD_MAX, checkNewPassword, type PasswordProblem } from "./password-rules.ts";

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 32;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password.normalize("NFKC"), salt, KEYLEN, { N, r: R, p: P });
  return ["scrypt", N, R, P, salt.toString("base64url"), hash.toString("base64url")].join("$");
}

export function isPasswordHash(value: string): boolean {
  return /^scrypt\$\d+\$\d+\$\d+\$[\w-]+\$[\w-]+$/.test(value);
}

/**
 * Compare a typed password with what is stored: a scrypt hash, or (for
 * `ADMIN_PASSWORD` set in plain text) the password itself, compared in
 * constant time through SHA-256. Never throws.
 */
export function verifyPassword(password: string, stored: string | undefined | null): boolean {
  if (typeof password !== "string" || !password || !stored || password.length > PASSWORD_MAX) return false;
  try {
    if (isPasswordHash(stored)) {
      const [, n, r, p, salt, hash] = stored.split("$");
      const expected = Buffer.from(hash, "base64url");
      const actual = scryptSync(password.normalize("NFKC"), Buffer.from(salt, "base64url"), expected.length, {
        N: Number(n),
        r: Number(r),
        p: Number(p),
        maxmem: 64 * 1024 * 1024,
      });
      return timingSafeEqual(actual, expected);
    }
    const a = createHash("sha256").update(password.normalize("NFKC")).digest();
    const b = createHash("sha256").update(stored.normalize("NFKC")).digest();
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
