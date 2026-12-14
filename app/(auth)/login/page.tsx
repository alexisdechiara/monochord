import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { getTranslations } from "next-intl/server";
import { musicBrainzSignInEnabled, signIn } from "@/auth";
import { isSetupFinished } from "@/lib/instance-config";
import { Wordmark } from "@/components/layout/wordmark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ownerUsername } from "@/lib/owner-name";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Login");
  return { title: t("title"), description: t("metaDescription") };
}

const LB_SETTINGS_URL = "https://listenbrainz.org/settings/";

/**
 * Sign-in failures land here as `?error=<code>`: `CredentialsSignin`
 * (+ `&code=<reason>`) for the token, `NotOwner` / `AccessDenied` for
 * MetaBrainz, anything else as the generic "couldn't sign in".
 */
function errorKeys(error: string, code: string | undefined) {
  if (error === "CredentialsSignin") {
    switch (code) {
      case "not_owner":
        return { title: "notOwnerTitle", body: "tokenNotOwnerBody" } as const;
      case "unreachable":
        return { title: "unreachableTitle", body: "unreachableBody" } as const;
      case "rate_limited":
        return { title: "rateLimitedTitle", body: "rateLimitedBody" } as const;
      default:
        return { title: "tokenInvalidTitle", body: "tokenInvalidBody" } as const;
    }
  }
  switch (error) {
    case "NotOwner":
      return { title: "notOwnerTitle", body: "notOwnerBody" } as const;
    case "AccessDenied":
      return { title: "deniedTitle", body: "deniedBody" } as const;
    default:
      return { title: "failedTitle", body: "failedBody" } as const;
  }
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; code?: string }>;
}) {
  const { error, code } = await searchParams;
  const t = await getTranslations("Login");
  const authError = error ? errorKeys(error, code) : null;
  const withMetaBrainz = musicBrainzSignInEnabled();

  async function continueWithMetaBrainz() {
    "use server";
    // Back to the wizard when the owner still has steps to finish.
    await signIn("musicbrainz", { redirectTo: isSetupFinished() ? "/" : "/setup" });
  }
  async function signInWithToken(formData: FormData) {
    "use server";
    const token = formData.get("token");
    try {
      await signIn("listenbrainz", {
        token: typeof token === "string" ? token : "",
        redirectTo: isSetupFinished() ? "/" : "/setup",
      });
    } catch (err) {
      // signIn redirects on success (rethrown below); a refused token is
      // an AuthError whose code names the reason, never the token.
      if (err instanceof AuthError) {
        const reason = "code" in err && typeof err.code === "string" ? err.code : "invalid";
        redirect(`/login?error=CredentialsSignin&code=${encodeURIComponent(reason)}`);
      }
      throw err;
    }
  }

  return (
    <main className="bg-muted/40 flex min-h-svh flex-1 items-center justify-center px-4 py-16">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <Wordmark owner={ownerUsername()} className="text-2xl" />
        </div>
        {authError && (
          <div
            role="alert"
            className="border-destructive/30 bg-destructive/5 text-foreground mb-4 rounded-2xl border p-4"
          >
            <p className="text-sm font-semibold">{t(authError.title)}</p>
            <p className="text-muted-foreground mt-1 text-xs leading-5">{t(authError.body)}</p>
          </div>
        )}
        <div className="bg-card rounded-2xl border p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground mt-2 text-sm leading-6">{t("intro")}</p>
          {withMetaBrainz ? (
            <form action={continueWithMetaBrainz} className="mt-8">
              <Button type="submit" size="lg" className="w-full pointer-coarse:h-11">
                {authError ? t("retry") : t("continue")}
              </Button>
            </form>
          ) : (
            <form action={signInWithToken} className="mt-6 flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="login-token">{t("tokenLabel")}</Label>
                <Input
                  id="login-token"
                  name="token"
                  type="password"
                  autoComplete="current-password"
                  spellCheck={false}
                  required
                  aria-describedby="login-token-help"
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                />
                <p id="login-token-help" className="text-muted-foreground text-xs leading-5">
                  {t.rich("tokenHelp", {
                    link: (c) => (
                      <a
                        href={LB_SETTINGS_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="text-foreground font-medium underline underline-offset-4"
                      >
                        {c}
                      </a>
                    ),
                  })}
                </p>
              </div>
              <Button type="submit" size="lg" className="w-full pointer-coarse:h-11">
                {t("tokenSubmit")}
              </Button>
            </form>
          )}
        </div>
        <div className="mt-6 text-center">
          <Link
            href="/"
            className="text-muted-foreground hover:text-foreground text-xs underline-offset-4 hover:underline"
          >
            {t("back")}
          </Link>
        </div>
      </div>
    </main>
  );
}
