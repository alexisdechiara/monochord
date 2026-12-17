import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Wordmark } from "@/components/layout/wordmark";
import { SetupWizard } from "@/components/setup/setup-wizard";
import { musicBrainzSignInEnabled } from "@/auth";
import type { SetupErrorCode } from "./actions";
import { instanceConfigProblem, isSetByEnv, isSetupFinished } from "@/lib/instance-config";
import { currentViewer } from "@/lib/owner";
import { isOwnerName, ownerUsername } from "@/lib/owner-name";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Setup");
  return { title: t("metaTitle"), robots: { index: false } };
}

/**
 * First-visit setup. The proxy sends every page here until an owner
 * exists; the signed-in owner can also come back to finish it. Once
 * finished, the page is gone for good.
 */
export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  // An instance.json that exists but can't be read: say so instead of
  // reopening the wizard (nothing was erased, the owner fixes the file).
  const configProblem = instanceConfigProblem();
  if (!configProblem && isSetupFinished()) redirect("/");
  const viewer = await currentViewer();
  const signedInOwner = viewer && isOwnerName(viewer, ownerUsername()) ? viewer : null;
  const metaBrainz = musicBrainzSignInEnabled();
  // MusicBrainz can't say who created the OAuth app, so the MetaBrainz
  // sign-in needs OWNER_USERNAME to know which account to let in.
  const missingOwner = metaBrainz && !isSetByEnv("OWNER_USERNAME");
  const { error } = await searchParams;
  const locale = await getLocale();
  const t = await getTranslations("Setup");
  return (
    <main className="bg-muted/40 flex min-h-svh flex-1 flex-col items-center justify-center px-4 py-10 sm:py-16">
      <div className="flex w-full max-w-md flex-col gap-6">
        <div className="flex justify-center">
          <Wordmark owner="" className="text-2xl" />
        </div>
        {configProblem ? (
          <section className="bg-card rounded-2xl border p-6 shadow-sm sm:p-8" role="alert">
            <h1 className="text-2xl font-semibold tracking-tight">{t("configBroken.title")}</h1>
            <p className="text-muted-foreground mt-2 text-sm leading-6">
              {t.rich("configBroken.body", {
                code: (c) => <code className="bg-muted rounded px-1 py-0.5 text-xs">{c}</code>,
              })}
            </p>
            <Link
              href="/"
              prefetch={false}
              className="bg-primary text-primary-foreground mt-5 inline-flex h-10 items-center rounded-md px-4 text-sm font-medium pointer-coarse:h-11"
            >
              {t("configBroken.retry")}
            </Link>
          </section>
        ) : missingOwner ? (
          <section className="bg-card rounded-2xl border p-6 shadow-sm sm:p-8">
            <h1 className="text-2xl font-semibold tracking-tight">{t("missingOwner.title")}</h1>
            <p className="text-muted-foreground mt-2 text-sm leading-6">
              {t.rich("missingOwner.body", {
                code: (c) => <code className="bg-muted rounded px-1 py-0.5 text-xs">{c}</code>,
              })}
            </p>
          </section>
        ) : (
          <SetupWizard
            mode={metaBrainz ? "metabrainz" : "token"}
            claimedBy={signedInOwner}
            fixedOwner={isSetByEnv("OWNER_USERNAME") ? ownerUsername() : null}
            locale={locale}
            initialError={error === "saveFailed" ? ("saveFailed" satisfies SetupErrorCode) : null}
            envLocked={{
              timezone: isSetByEnv("DISPLAY_TIMEZONE"),
              defaultLocale: isSetByEnv("DEFAULT_LOCALE"),
              fanartKey: isSetByEnv("FANART_API_KEY"),
            }}
          />
        )}
      </div>
    </main>
  );
}
