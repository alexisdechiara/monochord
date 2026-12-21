import { getTranslations } from "next-intl/server";

import { InstanceForm } from "@/components/admin/instance-form";
import { ConcertsForm } from "@/components/admin/concerts-form";
import { ProfileDescriptionForm } from "@/components/admin/profile-description-form";
import { descriptionAiAvailable, getProfileDescription } from "@/lib/profile-description";
import { getConcertSettings, hasTicketmasterKey } from "@/lib/concerts-server";
import { displayTimeZone } from "@/lib/display-timezone";
import { defaultLocale } from "@/lib/i18n/config";
import { isSetByEnv, readInstanceConfig } from "@/lib/instance-config";
import { ownerUsername } from "@/lib/owner-name";
import { nameParams } from "@/lib/i18n/elision";

export default async function AdminInstancePage() {
  const t = await getTranslations("Admin.instance");
  const config = readInstanceConfig();
  return (
    <section aria-labelledby="admin-instance" className="flex flex-col gap-6">
      <div>
        <h2 id="admin-instance" className="text-lg font-semibold">
          {t("title")}
        </h2>
        <p className="text-muted-foreground mt-1 text-sm leading-6">
          {t("intro", nameParams("owner", ownerUsername()))}
        </p>
      </div>
      <ProfileDescriptionForm
        initial={getProfileDescription()?.text ?? ""}
        aiAvailable={descriptionAiAvailable()}
      />
      <InstanceForm
        initial={{
          timezone: displayTimeZone(),
          defaultLocale: defaultLocale(),
          // The key itself is never sent back to the browser.
          hasFanartKey: !!(config.fanartKey || process.env.FANART_API_KEY),
        }}
        envLocked={{
          timezone: isSetByEnv("DISPLAY_TIMEZONE"),
          defaultLocale: isSetByEnv("DEFAULT_LOCALE"),
          fanartKey: isSetByEnv("FANART_API_KEY"),
        }}
      />
      <ConcertsForm initial={getConcertSettings()} hasTicketmasterKey={hasTicketmasterKey()} />
    </section>
  );
}
