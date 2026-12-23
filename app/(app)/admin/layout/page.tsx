import { getTranslations } from "next-intl/server";

import { LayoutEditor } from "@/components/admin/layout-editor";
import { getGlobalLayout, getLayoutVersions, getPageLayout } from "@/lib/page-layout-server";

export default async function AdminLayoutPage() {
  const t = await getTranslations("Admin.layout");
  return (
    <section aria-labelledby="admin-layout" className="flex flex-col gap-6">
      <div>
        <h2 id="admin-layout" className="text-lg font-semibold">
          {t("title")}
        </h2>
        <p className="text-muted-foreground mt-1 text-sm leading-6">{t("intro")}</p>
      </div>
      <LayoutEditor
        initialPage={getPageLayout("overview")}
        initialGlobal={getGlobalLayout()}
        versions={getLayoutVersions("overview")}
        stickyBar
      />
    </section>
  );
}
