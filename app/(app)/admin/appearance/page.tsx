import { getTranslations } from "next-intl/server";

import { ThemeEditor } from "@/components/admin/theme-editor";
import { getActiveTheme } from "@/lib/theme-server";
import { DEFAULT_THEME } from "@/lib/theme";

export default async function AdminAppearancePage() {
  const t = await getTranslations("Admin.appearance");
  const active = getActiveTheme();
  return (
    <section aria-labelledby="admin-appearance" className="flex flex-col gap-6">
      <div>
        <h2 id="admin-appearance" className="text-lg font-semibold">
          {t("title")}
        </h2>
        <p className="text-muted-foreground mt-1 text-sm leading-6">{t("intro")}</p>
      </div>
      <ThemeEditor initial={active ?? DEFAULT_THEME} isCustom={!!active} />
    </section>
  );
}
