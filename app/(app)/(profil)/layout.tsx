import type { ReactNode } from "react";
import { Suspense } from "react";
import {
  UserPageHeader,
  UserPageHeaderSkeleton,
} from "@/components/achordion/user-page-header";
import { getTranslations } from "next-intl/server";
import { ownerUsername } from "@/lib/owner-name";
import { OwnerDataWarning } from "@/components/achordion/owner-data-warning";
import { StatErrorScope } from "@/components/achordion/stat-error-scope";
import { nameParams } from "@/lib/i18n/elision";

export async function generateMetadata() {
  const name = ownerUsername();
  const t = await getTranslations("Metadata");
  const title = t("profileTitle", { name });
  const description = t("profileDescription", nameParams("name", name));
  return {
    title: { absolute: title },
    description,
    openGraph: { title, description, type: "profile" as const },
    twitter: {
      card: "summary_large_image" as const,
      title,
      description,
    },
  };
}

export default function ProfileLayout({ children }: { children: ReactNode }) {
  const name = ownerUsername();
  return (
    <>
      <OwnerDataWarning />
      {/* Own Suspense boundary so the header's upstream call streams
          independently and never gates the tab content below. */}
      <Suspense fallback={<UserPageHeaderSkeleton />}>
        <UserPageHeader name={name} />
      </Suspense>
      <StatErrorScope>{children}</StatErrorScope>
    </>
  );
}
