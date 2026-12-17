/** Rules for a new owner password. Pure, safe in client components. */
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 256;

export type PasswordProblem = "passwordShort" | "passwordLong" | "passwordMismatch";

/** Why a new password (and its confirmation) can't be used, or null. */
export function checkNewPassword(password: string, confirm: string): PasswordProblem | null {
  if (typeof password !== "string" || password.length < PASSWORD_MIN) return "passwordShort";
  if (password.length > PASSWORD_MAX) return "passwordLong";
  if (password !== confirm) return "passwordMismatch";
  return null;
}
