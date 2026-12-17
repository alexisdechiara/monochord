import { getFormatter, getTranslations } from "next-intl/server";

import { AiProviderForm, AiUsageCard } from "@/components/admin/ai-settings";
import { aiAdminData } from "@/lib/ai/admin-data";
import { displayTimeZone } from "@/lib/display-timezone";

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-card min-w-0 rounded-xl border p-4">
      <dt className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{label}</dt>
      <dd className="mt-1 truncate text-lg font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

export default async function AdminAiPage() {
  const t = await getTranslations("Admin.ai");
  const format = await getFormatter();
  const data = aiAdminData();
  const m = data.month;
  const usd = (micro: number) =>
    format.number(micro / 1_000_000, {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: micro > 0 && micro < 10_000 ? 4 : 2,
    });
  const budget = data.settings.monthlyBudgetUsd;
  const share = budget ? Math.min(1, m.costMicroUsd / (budget * 1_000_000)) : null;

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="admin-ai-usage" className="flex flex-col gap-4">
        <div>
          <h2 id="admin-ai-usage" className="text-lg font-semibold">
            {t("counter.title")}
          </h2>
          <p className="text-muted-foreground mt-1 text-sm leading-6">
            {t("counter.intro", {
              since: format.dateTime(new Date(m.since), { dateStyle: "long", timeZone: displayTimeZone() }),
            })}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={t("counter.cost")}>{usd(m.costMicroUsd)}</Stat>
          <Stat label={t("counter.tokens")}>{format.number(m.inputTokens + m.outputTokens)}</Stat>
          <Stat label={t("counter.calls")}>{format.number(m.calls)}</Stat>
          <Stat label={t("counter.cached")}>{format.number(m.cachedHits)}</Stat>
        </dl>
        <p className="text-muted-foreground text-xs leading-5">
          {t("counter.split", {
            input: format.number(m.inputTokens),
            output: format.number(m.outputTokens),
            cacheRead: format.number(m.cacheReadTokens),
          })}
        </p>
        {share !== null && budget !== null && (
          <div className="flex flex-col gap-1.5">
            <div
              className="bg-muted h-2 overflow-hidden rounded-full"
              role="meter"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(share * 100)}
              aria-label={t("counter.budgetLabel")}
            >
              <div
                className={share >= 1 ? "bg-destructive h-full" : "bg-primary h-full"}
                style={{ width: `${share * 100}%` }}
              />
            </div>
            <p className="text-muted-foreground text-xs">
              {t("counter.budget", { spent: usd(m.costMicroUsd), budget: usd(budget * 1_000_000) })}
            </p>
          </div>
        )}
      </section>

      <section aria-labelledby="admin-ai-provider" className="flex flex-col gap-4">
        <div>
          <h2 id="admin-ai-provider" className="text-lg font-semibold">
            {t("provider.title")}
          </h2>
          <p className="text-muted-foreground mt-1 text-sm leading-6">{t("provider.intro")}</p>
        </div>
        <AiProviderForm
          initial={data.settings}
          hasKey={data.hasKey}
          keyFromEnv={data.keyFromEnv}
          problem={data.problem}
          database={data.database}
        />
      </section>

      <section aria-labelledby="admin-ai-usages" className="flex flex-col gap-4">
        <div>
          <h2 id="admin-ai-usages" className="text-lg font-semibold">
            {t("usagesTitle")}
          </h2>
          <p className="text-muted-foreground mt-1 text-sm leading-6">{t("usagesIntro")}</p>
        </div>
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {data.usages.map((u) => (
            <li key={u.id} className="min-w-0">
              <AiUsageCard
                usage={u}
                defaultModel={data.settings.defaultModel ?? data.providerDefaultModel}
                configured={data.problem === null}
                monthCost={usd(u.month.costMicroUsd)}
              />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
