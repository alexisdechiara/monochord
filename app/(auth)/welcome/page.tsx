import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { LayoutEditor } from "@/components/admin/layout-editor";
import { WelcomeFinish, WelcomeThemeStep } from "@/components/setup/welcome-form";
import { Wordmark } from "@/components/layout/wordmark";
import { getAppearance } from "@/lib/appearance-server";
import { isOwner } from "@/lib/owner";
import { ownerUsername } from "@/lib/owner-name";
import { getGlobalLayout, getLayoutVersions, getPageLayout } from "@/lib/page-layout-server";
import { getActiveTheme } from "@/lib/theme-server";
import { DEFAULT_THEME } from "@/lib/theme";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Welcome");
  return { title: t("metaTitle"), robots: { index: false } };
}

/**
 * First-run personalisation, shown to the owner after setup or their
 * first sign-in: 1. theme, main colour and adaptive colours; 2. where
 * the overview's blocks go. Everything stays editable in /admin.
 */
export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  if (!(await isOwner())) redirect("/login");
  const layoutStep = (await searchParams).step === "layout";
  const t = await getTranslations("Welcome");
  return (
    <main className="bg-muted/40 flex min-h-svh flex-1 flex-col items-center px-4 py-10 sm:py-16">
      <div className={cn("flex w-full flex-col gap-6", layoutStep ? "max-w-5xl" : "max-w-2xl")}>
        <div className="flex justify-center">
          <Wordmark owner={ownerUsername()} className="text-2xl" />
        </div>
        {layoutStep ? (
          <section
            aria-labelledby="welcome-layout-title"
            className="bg-card flex min-w-0 flex-col gap-6 rounded-2xl border p-4 shadow-sm sm:p-8"
          >
            <div className="flex flex-col gap-2">
              <p className="text-muted-foreground text-xs">{t("stepOf", { current: 2, total: 2 })}</p>
              <h1 id="welcome-layout-title" className="text-2xl font-semibold tracking-tight">
                {t("layoutTitle")}
              </h1>
              <p className="text-muted-foreground text-sm leading-6">{t("layoutIntro")}</p>
            </div>
            <LayoutEditor
              initialPage={getPageLayout("overview")}
              initialGlobal={getGlobalLayout()}
              versions={getLayoutVersions("overview")}
            />
            <WelcomeFinish />
          </section>
        ) : (
          <WelcomeThemeStep initialTheme={getActiveTheme() ?? DEFAULT_THEME} initialAdaptive={getAppearance().adaptive} />
        )}
      </div>
    </main>
  );
}
