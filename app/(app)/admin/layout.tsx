import type { Metadata } from "next";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { SectionTabs } from "@/components/achordion/section-tabs";
import { ADMIN_SECTIONS, adminHref } from "@/lib/admin-sections";
import { isOwner } from "@/lib/owner";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Admin");
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

/**
 * The owner's admin space. Every page under it is owner-only: visitors
 * and other accounts go to the sign-in page. Each server action checks
 * `requireOwner()` again on its own.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  if (!(await isOwner())) redirect("/login");
  const t = await getTranslations("Admin");
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
      <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
        {t("eyebrow")}
      </p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{t("title")}</h1>
      <SectionTabs
        className="mt-4"
        ariaLabel={t("sectionsLabel")}
        tabs={ADMIN_SECTIONS.map((s) => ({
          href: adminHref(s),
          label: t(`sections.${s}`),
          exact: false,
        }))}
      />
      <div className="mt-6 sm:mt-8">{children}</div>
    </div>
  );
}
