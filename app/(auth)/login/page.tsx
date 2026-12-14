import Link from "next/link";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { signIn } from "@/auth";
import { Wordmark } from "@/components/layout/wordmark";
import { Button } from "@/components/ui/button";
import { ownerUsername } from "@/lib/owner-name";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Login");
  return { title: t("title"), description: t("metaDescription") };
}

/**
 * Auth.js routes sign-in failures here as `?error=<code>`.
 * `Configuration` is its catch-all for a failed OAuth callback, which in
 * practice is usually MusicBrainz being briefly unreachable.
 */
function errorKeys(code: string) {
  switch (code) {
    case "NotOwner":
      return { title: "notOwnerTitle", body: "notOwnerBody" } as const;
    case "AccessDenied":
      return { title: "deniedTitle", body: "deniedBody" } as const;
    case "Verification":
      return { title: "expiredTitle", body: "expiredBody" } as const;
    default:
      return { title: "failedTitle", body: "failedBody" } as const;
  }
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const t = await getTranslations("Login");
  const authError = error ? errorKeys(error) : null;

  async function continueWithMusicBrainz() {
    "use server";
    await signIn("musicbrainz", { redirectTo: "/" });
  }

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="w-full max-w-sm">
        <div className="mb-10 flex justify-center">
          <Wordmark owner={ownerUsername()} className="text-2xl" />
        </div>
        {authError && (
          <div
            role="alert"
            className="border-destructive/30 bg-destructive/5 text-foreground mb-4 rounded-2xl border p-4"
          >
            <p className="text-sm font-semibold">{t(authError.title)}</p>
            <p className="text-muted-foreground mt-1 text-xs leading-5">
              {t(authError.body)}
            </p>
          </div>
        )}
        <div className="border-border/60 bg-card/40 rounded-2xl border p-8">
          <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground mt-2 text-sm leading-6">
            {t("intro")}
          </p>
          <form action={continueWithMusicBrainz} className="mt-8">
            <Button type="submit" size="lg" className="w-full">
              {authError ? t("retry") : t("continue")}
            </Button>
          </form>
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
