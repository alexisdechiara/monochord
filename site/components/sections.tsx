import { getTranslations } from "next-intl/server";
import {
  ArrowRight,
  CalendarHeart,
  ChartColumn,
  Check,
  Disc3,
  Earth,
  Eye,
  Flame,
  History,
  KeyRound,
  Languages,
  LayoutDashboard,
  Orbit,
  Palette,
  Plus,
  Share2,
  ShieldCheck,
  Ticket,
  type LucideIcon,
} from "lucide-react";
import { COMPOSE_FILE, DEMO_URL, GITHUB_URL, GUIDE_URL } from "@/lib/links";
import { AppMock } from "./app-mock";
import { CopyButton } from "./copy-button";
import { GithubIcon } from "./github-icon";
import { Section, SectionHeading } from "./section";

const BUTTON_PRIMARY =
  "bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-medium transition-colors";
const BUTTON_SECONDARY =
  "border-border hover:bg-muted inline-flex h-11 items-center justify-center gap-2 rounded-full border px-5 text-sm font-medium transition-colors";

export async function Hero() {
  const t = await getTranslations("Hero");
  return (
    <div className="relative overflow-hidden">
      {/* Soft violet light behind the title. */}
      <div
        aria-hidden
        className="bg-primary/15 pointer-events-none absolute -top-40 left-1/2 h-[28rem] w-[56rem] -translate-x-1/2 rounded-full blur-3xl"
      />
      <div className="relative mx-auto max-w-6xl px-5 pt-16 pb-12 sm:px-8 sm:pt-24">
        <div className="max-w-3xl">
          <p className="border-border bg-background/70 text-muted-foreground inline-flex rounded-full border px-3 py-1 text-xs sm:text-sm">
            {t("eyebrow")}
          </p>
          <h1 className="mt-6 text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-6xl md:text-7xl">
            {t("title")}
          </h1>
          <p className="text-muted-foreground mt-6 max-w-2xl text-lg leading-8 text-pretty sm:text-xl">
            {t("lead")}
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <a href={DEMO_URL} className={BUTTON_PRIMARY}>
              {t("demo")}
              <ArrowRight className="size-4" aria-hidden />
            </a>
            <a href="#install" className={BUTTON_SECONDARY}>
              {t("install")}
            </a>
          </div>
          <p className="text-muted-foreground mt-4 text-sm">{t("license")}</p>
        </div>

        <figure className="mt-14 sm:mt-20" aria-label={t("illustration")}>
          <div aria-hidden>
            <AppMock />
          </div>
        </figure>
      </div>
    </div>
  );
}

const FEATURES: { id: string; icon: LucideIcon }[] = [
  { id: "overview", icon: LayoutDashboard },
  { id: "history", icon: History },
  { id: "stats", icon: ChartColumn },
  { id: "memories", icon: CalendarHeart },
  { id: "records", icon: Flame },
  { id: "map", icon: Earth },
  { id: "catalog", icon: Disc3 },
  { id: "releases", icon: Ticket },
  { id: "relations", icon: Orbit },
  { id: "share", icon: Share2 },
  { id: "themes", icon: Palette },
  { id: "languages", icon: Languages },
];

export async function Features() {
  const t = await getTranslations("Features");
  return (
    <Section id="features">
      <SectionHeading eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />
      <ul className="border-border mt-14 grid grid-cols-1 overflow-hidden rounded-2xl border sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(({ id, icon: Icon }) => (
          <li
            key={id}
            className="border-border -mt-px -ml-px border-t border-l p-6 sm:p-8"
          >
            <span className="bg-accent text-primary inline-flex size-10 items-center justify-center rounded-xl">
              <Icon className="size-5" aria-hidden />
            </span>
            <h3 className="mt-5 text-base font-semibold tracking-tight">{t(`items.${id}.title`)}</h3>
            <p className="text-muted-foreground mt-2 text-sm leading-6">{t(`items.${id}.body`)}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const OWNER_ITEMS: { id: string; icon: LucideIcon }[] = [
  { id: "public", icon: Eye },
  { id: "owner", icon: KeyRound },
  { id: "token", icon: ShieldCheck },
];

export async function Owner() {
  const t = await getTranslations("Owner");
  return (
    <div className="bg-muted/50 border-border border-y">
      <Section>
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} />
        <ul className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
          {OWNER_ITEMS.map(({ id, icon: Icon }) => (
            <li key={id} className="border-border bg-background rounded-2xl border p-6">
              <Icon className="text-primary size-6" aria-hidden />
              <h3 className="mt-4 font-semibold tracking-tight">{t(`items.${id}.title`)}</h3>
              <p className="text-muted-foreground mt-2 text-sm leading-6">{t(`items.${id}.body`)}</p>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

export async function Data() {
  const t = await getTranslations("Data");
  const items = ["backup", "export", "tracking", "images"] as const;
  return (
    <Section id="data" className="grid grid-cols-1 items-center gap-12 lg:grid-cols-2">
      <SectionHeading eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />
      <ul className="space-y-3">
        {items.map((id) => (
          <li key={id} className="border-border flex items-start gap-3 rounded-xl border p-4">
            <span className="bg-primary text-primary-foreground mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full">
              <Check className="size-3.5" aria-hidden />
            </span>
            <span className="text-sm leading-6">{t(`items.${id}`)}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export async function Install() {
  const t = await getTranslations("Install");
  const steps = ["compose", "run", "wizard"] as const;
  return (
    <div className="bg-muted/50 border-border border-y">
      <Section id="install" className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div>
          <SectionHeading eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />
          <ol className="mt-10 space-y-6">
            {steps.map((id, i) => (
              <li key={id} className="flex gap-4">
                <span className="border-border bg-background text-primary inline-flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold tabular-nums">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <h3 className="font-semibold tracking-tight">{t(`steps.${id}.title`)}</h3>
                  <p className="text-muted-foreground mt-1 text-sm leading-6">{t(`steps.${id}.body`)}</p>
                </div>
              </li>
            ))}
          </ol>
          <a
            href={GUIDE_URL}
            className="text-primary mt-8 inline-flex items-center gap-1.5 text-sm font-medium underline-offset-4 hover:underline"
          >
            {t("guide")}
            <ArrowRight className="size-4" aria-hidden />
          </a>
        </div>

        <div className="min-w-0 self-start overflow-hidden rounded-2xl bg-zinc-950 shadow-xl ring-1 ring-white/10">
          <div className="flex items-center justify-between border-b border-white/10 py-1 pr-1 pl-4">
            <span className="font-mono text-xs text-zinc-400">docker-compose.yml</span>
            <CopyButton text={COMPOSE_FILE} />
          </div>
          <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-6 text-zinc-100 sm:p-5">
            <code>{COMPOSE_FILE}</code>
          </pre>
          <div className="border-t border-white/10 px-4 py-3 font-mono text-[13px] text-zinc-100 sm:px-5">
            <span className="text-zinc-500 select-none">$ </span>docker compose up -d
          </div>
        </div>
      </Section>
    </div>
  );
}

export async function Faq() {
  const t = await getTranslations("Faq");
  const items = ["listenbrainz", "multi", "free", "sources", "origin"] as const;
  return (
    <Section id="faq" className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <SectionHeading eyebrow={t("eyebrow")} title={t("title")} />
      <div className="divide-border border-border divide-y border-y">
        {items.map((id) => (
          <details key={id} className="group py-1">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium">
              {t(`items.${id}.q`)}
              <Plus
                className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-45"
                aria-hidden
              />
            </summary>
            <p className="text-muted-foreground pb-5 text-sm leading-7">{t(`items.${id}.a`)}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}

export async function Cta() {
  const t = await getTranslations("Cta");
  return (
    <Section className="pt-0 sm:pt-0">
      <div className="bg-foreground text-background relative overflow-hidden rounded-3xl px-6 py-16 text-center sm:px-12 sm:py-20">
        <div
          aria-hidden
          className="bg-primary/40 pointer-events-none absolute -bottom-32 left-1/2 h-64 w-[40rem] -translate-x-1/2 rounded-full blur-3xl"
        />
        <h2 className="relative mx-auto max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
          {t("title")}
        </h2>
        <div className="relative mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <a href={DEMO_URL} className={BUTTON_PRIMARY}>
            {t("demo")}
            <ArrowRight className="size-4" aria-hidden />
          </a>
          <a
            href={GITHUB_URL}
            className="border-background/20 hover:bg-background/10 inline-flex h-11 items-center justify-center gap-2 rounded-full border px-5 text-sm font-medium transition-colors"
          >
            <GithubIcon className="size-4" />
            {t("github")}
          </a>
        </div>
      </div>
    </Section>
  );
}
