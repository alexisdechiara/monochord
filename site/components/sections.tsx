import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { ArrowRight, Check, Eye, KeyRound, Plus, ShieldCheck, type LucideIcon } from "lucide-react";
import { COMPOSE_FILE, DEMO_URL, GITHUB_URL, GUIDE_URL } from "@/lib/links";
import { cn } from "@/lib/utils";
import { AppMock } from "./app-mock";
import { Bars } from "./bars";
import { CopyButton } from "./copy-button";
import { Cover } from "./cover";
import { Galaxies } from "./galaxies";
import { GithubIcon } from "./github-icon";
import { Section, SectionHeading } from "./section";
import { ThemeTry } from "./theme-try";
import { MonochordMark } from "./wordmark-mark";

const BUTTON = "inline-flex h-12 items-center justify-center gap-2 rounded-xl px-5 font-medium transition-colors";
const BUTTON_PRIMARY = cn(BUTTON, "bg-primary text-primary-foreground hover:bg-primary/90");
const BUTTON_SECONDARY = cn(BUTTON, "border-border hover:bg-muted border");

const H2 = "text-3xl font-semibold tracking-tight text-balance sm:text-[2.5rem] sm:leading-[1.1]";

export async function Hero() {
  const t = await getTranslations("Hero");
  return (
    <div className="mx-auto max-w-6xl px-5 pt-10 pb-4 sm:px-8 sm:pt-16">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
        <h1 className="max-w-[14ch] text-[2.5rem] leading-[1.02] font-semibold tracking-[-0.04em] text-balance sm:text-6xl lg:text-[4.25rem]">
          {t("title")}
        </h1>
        <div className="max-w-md">
          <p className="text-muted-foreground text-lg leading-7 text-pretty">{t("lead")}</p>
          <div className="mt-5 flex flex-wrap gap-2.5">
            <a href={DEMO_URL} className={BUTTON_PRIMARY}>
              {t("demo")}
              <ArrowRight className="size-4" aria-hidden />
            </a>
            <a href="#install" className={BUTTON_SECONDARY}>
              {t("install")}
            </a>
          </div>
        </div>
      </div>
      <figure className="mt-9" aria-label={t("illustration")}>
        <div aria-hidden>
          <AppMock />
        </div>
      </figure>
      <div className="mt-8">
        <ThemeTry />
      </div>
    </div>
  );
}

/** A piece of the app under what it is for. */
function Piece({
  title,
  body,
  dark = false,
  className,
  children,
}: {
  title: string;
  body: string;
  dark?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <li
      className={cn(
        "flex min-w-0 flex-col justify-between gap-6 rounded-2xl p-5 sm:p-6",
        dark ? "border-border bg-[#0c0a14] text-white dark:border" : "bg-muted",
        className,
      )}
    >
      <div>
        <h3 className="text-xl font-semibold tracking-tight">{title}</h3>
        <p className={cn("mt-1.5 max-w-[46ch] leading-6", dark ? "text-[#c9c5d6]" : "text-muted-foreground")}>{body}</p>
      </div>
      {children}
    </li>
  );
}

const PANEL = "bg-background rounded-xl p-4";

export async function Features() {
  const t = await getTranslations("Showcase");
  const memories = [
    { id: "day", cover: "arcs" },
    { id: "first", cover: "field" },
    { id: "forgotten", cover: "peak" },
  ] as const;
  return (
    <Section id="features">
      <h2 className={cn(H2, "max-w-[22ch]")}>{t("title")}</h2>
      <ul className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-6 lg:grid-cols-15">
        <Piece dark title={t("galaxies.title")} body={t("galaxies.body")} className="md:col-span-6 lg:col-span-9">
          <Galaxies />
        </Piece>

        <Piece title={t("memories.title")} body={t("memories.body")} className="md:col-span-3 lg:col-span-6">
          <ul className={cn(PANEL, "space-y-3.5")}>
            {memories.map(({ id, cover }) => (
              <li key={id} className="flex items-center gap-3.5">
                <Cover kind={cover} className="size-13" />
                <div className="min-w-0">
                  <p className="text-muted-foreground text-sm">{t(`memories.items.${id}.when`)}</p>
                  <p className="font-semibold">{t(`memories.items.${id}.what`)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Piece>

        <Piece title={t("streaks.title")} body={t("streaks.body")} className="md:col-span-3 lg:col-span-5">
          <div className={PANEL}>
            <p className="text-5xl font-semibold tracking-tighter">{t("streaks.days", { count: 105 })}</p>
            <p className="text-muted-foreground mt-2 text-sm">{t("streaks.record", { count: 142 })}</p>
            <div className="bg-muted mt-3.5 h-2.5 overflow-hidden rounded-full">
              <div className="bg-primary h-full w-[74%] rounded-full" />
            </div>
          </div>
        </Piece>

        <Piece title={t("artist.title")} body={t("artist.body")} className="md:col-span-3 lg:col-span-5">
          <div className={PANEL}>
            <div className="flex items-center gap-3.5">
              <Cover kind="stripes" className="size-14 rounded-full" />
              <div className="min-w-0">
                <p className="text-lg leading-tight font-semibold">{t("artist.you")}</p>
                <p className="text-muted-foreground text-sm">{t("artist.rank")}</p>
              </div>
            </div>
            <dl className="mt-4 flex gap-7">
              {(["listens", "since"] as const).map((id) => (
                <div key={id} className="flex flex-col-reverse">
                  <dt className="text-muted-foreground text-sm">{t(`artist.${id}`)}</dt>
                  <dd className="text-2xl font-semibold tabular-nums">{id === "listens" ? 154 : "2021"}</dd>
                </div>
              ))}
            </dl>
            <Bars values={[21, 35, 14, 57, 43, 28, 64, 86, 50, 71, 100, 57]} className="mt-4 h-14" />
          </div>
        </Piece>

        <Piece title={t("cards.title")} body={t("cards.body")} className="md:col-span-3 lg:col-span-5">
          <div className="bg-deep rounded-xl p-4 text-white">
            <p className="text-sm">{t("cards.card")}</p>
            <div className="my-3 grid grid-cols-3 gap-2">
              <Cover kind="sun" className="w-full" />
              <Cover kind="waves" className="w-full" />
              <Cover kind="stripes" className="w-full" />
            </div>
            <MonochordMark className="h-3.5" />
          </div>
        </Piece>
      </ul>
      <p className="text-muted-foreground mt-6 max-w-3xl leading-7 text-pretty">{t("also")}</p>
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

export async function Install() {
  const t = await getTranslations("Install");
  const steps = ["compose", "run", "wizard"] as const;
  const facts = ["backup", "export", "tracking"] as const;
  return (
    <Section id="install" className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:gap-14">
      <div>
        <h2 className={H2}>{t("title")}</h2>
        <p className="text-muted-foreground mt-4 max-w-[52ch] leading-7 text-pretty">{t("lead")}</p>
        <ul className="mt-5 space-y-2">
          {facts.map((id) => (
            <li key={id} className="flex items-start gap-2.5">
              <Check className="text-primary mt-1 size-4 shrink-0" aria-hidden />
              {t(`facts.${id}`)}
            </li>
          ))}
        </ul>
      </div>
      <div className="min-w-0 space-y-4">
        <div className="rounded-xl bg-[#0c0a14] px-5 py-4 font-mono text-sm text-white ring-1 ring-white/10">
          <span className="text-zinc-400 select-none" aria-hidden>
            ${" "}
          </span>
          docker compose up -d
        </div>
        <details className="group border-border rounded-xl border">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-5 font-medium">
            {t("details")}
            <Plus
              className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-45"
              aria-hidden
            />
          </summary>
          <div className="space-y-5 px-5 pb-5">
            <ol className="space-y-4 pt-1">
              {steps.map((id, i) => (
                <li key={id} className="flex gap-3">
                  <span className="text-primary font-semibold tabular-nums">{i + 1}.</span>
                  <div className="min-w-0">
                    <h3 className="font-semibold">{t(`steps.${id}.title`)}</h3>
                    <p className="text-muted-foreground mt-0.5 text-sm leading-6">{t(`steps.${id}.body`)}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="overflow-hidden rounded-xl bg-[#0c0a14] ring-1 ring-white/10">
              <div className="flex items-center justify-between border-b border-white/10 py-1 pr-1 pl-4">
                <span className="font-mono text-xs text-zinc-400">docker-compose.yml</span>
                <CopyButton text={COMPOSE_FILE} />
              </div>
              <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-6 text-zinc-100">
                <code>{COMPOSE_FILE}</code>
              </pre>
            </div>
          </div>
        </details>
        <a
          href={GUIDE_URL}
          className="text-primary inline-flex min-h-11 items-center gap-1.5 font-medium underline-offset-4 hover:underline"
        >
          {t("guide")}
          <ArrowRight className="size-4" aria-hidden />
        </a>
      </div>
    </Section>
  );
}

export async function Faq() {
  const t = await getTranslations("Faq");
  const items = ["listenbrainz", "multi", "free", "sources", "origin"] as const;
  return (
    <div className="bg-muted/50 border-border border-t">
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
    </div>
  );
}

export async function Cta() {
  const t = await getTranslations("Cta");
  return (
    <Section>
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
            className={cn(BUTTON, "border-background/20 hover:bg-background/10 border")}
          >
            <GithubIcon className="size-4" />
            {t("github")}
          </a>
        </div>
      </div>
    </Section>
  );
}
