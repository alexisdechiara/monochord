"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowLeft, Check, Code2, Download, Link2, Share, Share2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DEFAULT_PERIOD,
  EMBED_SIZES,
  EMBED_THEMES,
  PICTURE_FORMATS,
  SHARE_CARDS,
  SHARE_PERIODS,
  embedSrc,
  iframeCode,
  ogImagePath,
  pageFromPath,
  relationsView,
  shareLink,
  type EmbedSize,
  type EmbedTheme,
  type PictureFormat,
  type ShareCardId,
  type SharePage,
  type SharePeriod,
} from "@/lib/share";

/**
 * The share panel: copy the link, the device's share menu, the
 * preview image (1200 × 630 PNG) and, for a card, the iframe code with
 * a live preview. One dialog everywhere; on phones it sits at the
 * bottom of the screen. Esc closes it and gives focus back to the
 * button (Base UI dialog).
 */

const FLASH_MS = 2600;

function useFlash(): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);
  return [
    on,
    () => {
      setOn(true);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setOn(false), FLASH_MS);
    },
  ];
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  render,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  render: (v: T) => string;
}) {
  return (
    <div role="group" aria-label={label} className="min-w-0">
      <p className="text-muted-foreground mb-1 text-xs font-medium">{label}</p>
      <div className="bg-muted flex gap-0.5 rounded-lg p-0.5">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={value === o}
            onClick={() => onChange(o)}
            className={cn(
              "min-h-8 flex-1 rounded-md px-2 text-xs transition-colors pointer-coarse:min-h-10",
              value === o
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {render(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

function MenuItem({
  icon,
  label,
  hint,
  done,
  ...rest
}: {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  done?: boolean;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className="hover:bg-muted focus-visible:bg-muted flex w-full min-w-0 items-center gap-3 rounded-lg px-2 py-2 text-left outline-none pointer-coarse:py-3"
      {...rest}
    >
      <span
        className={cn(
          "bg-muted flex size-8 shrink-0 items-center justify-center rounded-md",
          done && "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
        )}
        aria-hidden
      >
        {done ? <Check className="size-4" /> : icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="text-muted-foreground block truncate text-xs">{hint}</span>}
      </span>
    </button>
  );
}

function SharePanel({ page, card, name }: { page: SharePage; card: ShareCardId | null; name: string }) {
  const t = useTranslations("Share");
  const [view, setView] = useState<"menu" | "embed">("menu");
  const [period, setPeriod] = useState<SharePeriod>(DEFAULT_PERIOD);
  const [theme, setTheme] = useState<EmbedTheme>("auto");
  const [size, setSize] = useState<EmbedSize>("medium");
  const [format, setFormat] = useState<PictureFormat>("landscape");
  const [linkCopied, flashLink] = useFlash();
  const [codeCopied, flashCode] = useFlash();
  const [copyFailed, setCopyFailed] = useState(false);

  // Rendered only while the dialog is open (client side).
  const origin = window.location.origin;
  const hasPeriod = card ? SHARE_CARDS[card].period : false;
  // The Relations map has a picture of its own, in several shapes; its link keeps the artists shown.
  const pictured = !card && page === "relations";
  const link = shareLink(origin, page, card, hasPeriod ? period : null) + (pictured ? relationsView(window.location.search) : "");
  const image = card ? ogImagePath({ card, period }) : ogImagePath({ page, format: pictured ? format : undefined });
  const pixels = PICTURE_FORMATS[pictured ? format : "landscape"];
  const src = card ? embedSrc(origin, card, { period, theme }) : "";
  const code = card ? iframeCode(src, size, name) : "";

  const onCopyLink = async () => {
    const ok = await copyText(link);
    setCopyFailed(!ok);
    if (ok) flashLink();
  };
  const onNative = async () => {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: name, url: link });
      } catch {
        // Cancelled by the visitor: nothing to do.
      }
      return;
    }
    await onCopyLink();
  };
  const onCopyCode = async () => {
    const ok = await copyText(code);
    setCopyFailed(!ok);
    if (ok) flashCode();
  };

  const live = linkCopied ? t("linkCopied") : codeCopied ? t("codeCopied") : copyFailed ? t("copyFailed") : "";

  return (
    <>
      <DialogHeader className="pr-8">
        <DialogTitle>{card ? t("titleCard", { name }) : t("titlePage", { name })}</DialogTitle>
        <DialogDescription>{card ? t("subCard") : t("subPage")}</DialogDescription>
      </DialogHeader>

      {view === "menu" ? (
        <div className="-mx-2 flex min-w-0 flex-col">
          <MenuItem
            icon={<Link2 className="size-4" />}
            label={linkCopied ? t("linkCopied") : t("copyLink")}
            hint={link.replace(/^https?:\/\//, "")}
            done={linkCopied}
            onClick={onCopyLink}
          />
          <MenuItem icon={<Share className="size-4" />} label={t("native")} hint={t("nativeHint")} onClick={onNative} />
          <a
            href={image}
            download={`${card ?? page}${pictured && format !== "landscape" ? `-${format}` : ""}.png`}
            className="hover:bg-muted focus-visible:bg-muted flex w-full min-w-0 items-center gap-3 rounded-lg px-2 py-2 outline-none pointer-coarse:py-3"
          >
            <span className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-md" aria-hidden>
              <Download className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{t("download")}</span>
              <span className="text-muted-foreground block truncate text-xs">{t("downloadHint", { width: String(pixels.width), height: String(pixels.height) })}</span>
            </span>
          </a>
          {pictured && (
            <div className="space-y-2 px-2 pt-1 pb-2">
              <Choice
                label={t("format")}
                options={Object.keys(PICTURE_FORMATS) as PictureFormat[]}
                value={format}
                onChange={setFormat}
                render={(v) => t(`formats.${v}`)}
              />
              <div className="flex h-56 items-center justify-center rounded-xl bg-[#0c0c12]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  key={image}
                  src={image}
                  alt={t("preview")}
                  width={pixels.width}
                  height={pixels.height}
                  className="size-auto max-h-full max-w-full rounded-lg"
                />
              </div>
            </div>
          )}
          {card && (
            <MenuItem
              icon={<Code2 className="size-4" />}
              label={t("embed")}
              hint={t("embedHint")}
              onClick={() => setView("embed")}
            />
          )}
          <p className="text-muted-foreground border-border/60 mx-2 mt-2 border-t pt-3 text-xs">{t("publicNote")}</p>
        </div>
      ) : (
        <div className="flex min-w-0 flex-col gap-3">
          <button
            type="button"
            autoFocus
            onClick={() => setView("menu")}
            className="text-muted-foreground hover:text-foreground -ml-1 inline-flex min-h-8 items-center gap-1 self-start rounded-md px-1 text-xs pointer-coarse:min-h-11"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            {t("back")}
          </button>
          <div>
            <p className="text-muted-foreground mb-1 text-xs font-medium">{t("preview")}</p>
            <iframe
              key={src}
              src={src}
              title={name}
              loading="lazy"
              className="border-border/60 h-56 w-full rounded-xl border"
            />
          </div>
          <Choice
            label={t("theme")}
            options={EMBED_THEMES}
            value={theme}
            onChange={setTheme}
            render={(v) => t(`themes.${v}`)}
          />
          {theme === "auto" && <p className="text-muted-foreground -mt-2 text-xs">{t("autoHint")}</p>}
          {hasPeriod ? (
            <Choice
              label={t("period")}
              options={SHARE_PERIODS}
              value={period}
              onChange={setPeriod}
              render={(v) => t(`periods.${v}`)}
            />
          ) : (
            <p className="text-muted-foreground text-xs">{t("noPeriod")}</p>
          )}
          <Choice
            label={t("size")}
            options={EMBED_SIZES}
            value={size}
            onChange={setSize}
            render={(v) => t(`sizes.${v}`)}
          />
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-muted-foreground text-xs font-medium">{t("code")}</span>
            <textarea
              readOnly
              value={code}
              rows={3}
              onFocus={(e) => e.currentTarget.select()}
              className="bg-muted/50 border-border/60 w-full resize-none rounded-lg border p-2 font-mono text-xs leading-4 break-all"
            />
          </label>
          <Button onClick={onCopyCode} className="pointer-coarse:h-11">
            {codeCopied ? <Check className="size-4" aria-hidden /> : <Code2 className="size-4" aria-hidden />}
            {codeCopied ? t("codeCopied") : t("copyCode")}
          </Button>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {live}
      </p>
    </>
  );
}

const PANEL_CLASS =
  "max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md max-sm:top-auto max-sm:bottom-0 max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-b-none max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]";

/** Icon button in a card's header. */
export function CardShareButton({ card, name }: { card: ShareCardId; name: string }) {
  const t = useTranslations("Share");
  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("cardButton", { name })}
            className="text-muted-foreground hover:text-foreground -my-1.5 -mr-1.5 shrink-0 pointer-coarse:size-11"
          >
            <Share2 className="size-4" aria-hidden />
          </Button>
        }
      />
      <DialogContent className={PANEL_CLASS}>
        <SharePanel page={SHARE_CARDS[card].page} card={card} name={name} />
      </DialogContent>
    </Dialog>
  );
}

/** "Share this page", at the end of the profile tabs. Hidden off profile pages. */
export function PageShareButton({ className }: { className?: string }) {
  const t = useTranslations("Share");
  const tTabs = useTranslations("Tabs");
  const page = pageFromPath(usePathname());
  if (!page) return null;
  const name = tTabs(page);
  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className={cn(
              "text-muted-foreground hover:text-foreground relative h-8 shrink-0 gap-1.5 px-2 text-sm pointer-coarse:h-11",
              className,
            )}
          >
            <Share2 className="size-4" aria-hidden />
            <span className="max-sm:sr-only">{t("pageButton")}</span>
          </Button>
        }
      />
      <DialogContent className={PANEL_CLASS}>
        <SharePanel page={page} card={null} name={name} />
      </DialogContent>
    </Dialog>
  );
}
