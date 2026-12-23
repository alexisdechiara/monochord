import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { withVisitorVoice } from "@/lib/i18n/visitor-voice";
import { displayTimeZone } from "@/lib/display-timezone";
import { isOwner } from "@/lib/owner";

export default getRequestConfig(async () => {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  const locale = resolveLocale(
    cookieStore.get(LOCALE_COOKIE)?.value,
    headerList.get("accept-language"),
  );
  const [messages, visitor, owner] = await Promise.all([
    import(`../messages/${locale}.json`),
    import(`../messages/${locale}.visitor.json`),
    // Unreadable session: a visitor, like everywhere else.
    isOwner().catch(() => false),
  ]);
  return {
    locale,
    timeZone: displayTimeZone(),
    // The pages speak to the owner ("your year"), and about them to visitors.
    messages: owner ? messages.default : withVisitorVoice(messages.default, visitor.default),
  };
});
