"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, EyeOff, History, ImagePlus, Pencil, Plus, StickyNote, Trash2 } from "lucide-react";

import {
  saveGlobalLayoutAction,
  savePageLayoutAction,
  type AdminErrorCode,
} from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  BLOCK_WIDTHS,
  CONTENT_WIDTHS,
  DEFAULT_GLOBAL_LAYOUT,
  DEFAULT_LAYOUTS,
  DENSITIES,
  MAX_CUSTOM_BLOCKS,
  MAX_VERSIONS,
  OPTIONAL_TABS,
  addCustomBlock,
  isCustomBlock,
  moveVisibleBlock,
  visibleBlocks,
  type Block,
  type BlockWidth,
  type GlobalLayout,
  type LayoutVersion,
  type PageLayout,
} from "@/lib/page-layout";
import { cn } from "@/lib/utils";

import { BlockContentEditor } from "./layout-block-content";
import { LayoutCanvas, type CanvasView } from "./layout-canvas";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const CARD = "bg-card rounded-xl border p-4 sm:p-5";
const WIDTH_LABEL: Record<BlockWidth, string> = { third: "1/3", half: "1/2", "two-thirds": "2/3", full: "1" };
/** Narrowest first, as they are read. */
const WIDTHS = [...BLOCK_WIDTHS].reverse();

/**
 * Admin › Layout: the preview is the editor. Click a block to set it in the
 * panel beside it (stuck to the bottom of the screen below `lg`), or drag it.
 * Nothing reaches the site before "Save".
 */
export function LayoutEditor({
  initialPage,
  initialGlobal,
  versions,
  stickyBar = false,
}: {
  initialPage: PageLayout;
  initialGlobal: GlobalLayout;
  /** Earlier arrangements, newest first. */
  versions: LayoutVersion[];
  /** Keeps "Save" in view under the site header. */
  stickyBar?: boolean;
}) {
  const t = useTranslations("Admin.layout");
  const tErr = useTranslations("Admin.errors");
  const router = useRouter();
  const [layout, setLayout] = useState(initialPage);
  const [savedLayout, setSavedLayout] = useState(initialPage);
  const [global, setGlobal] = useState(initialGlobal);
  const [savedGlobal, setSavedGlobal] = useState(initialGlobal);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<CanvasView>("large");
  const [dialog, setDialog] = useState<"content" | "versions" | null>(null);
  const [error, setError] = useState<AdminErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  const shown = visibleBlocks(layout);
  const hidden = layout.blocks.filter((b) => !b.visible);
  const position = Math.max(0, shown.findIndex((b) => b.id === selected));
  const current: Block | undefined = shown[position];

  const dirty = !same(layout, savedLayout) || !same(global, savedGlobal);
  const isDefault = same(layout, DEFAULT_LAYOUTS.overview) && same(global, DEFAULT_GLOBAL_LAYOUT);
  const customCount = layout.blocks.filter(isCustomBlock).length;

  function patchBlock(id: string, patch: Partial<Block>) {
    setLayout({ ...layout, blocks: layout.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  }

  const name = (b: Block): string => {
    if (!isCustomBlock(b)) return t(`blocks.names.${b.id}`);
    const c = b.content;
    if (c?.kind === "text") return c.title || t("custom.textName");
    return c?.caption || c?.alt || t("custom.imageName");
  };

  function add(kind: "text" | "image") {
    const next = addCustomBlock(layout, kind);
    setLayout(next);
    setSelected(next.blocks[next.blocks.length - 1].id);
    setDialog("content");
  }

  /** Takes the current block off the page and selects the one that takes its place. */
  function takeOff(blocks: Block[]) {
    setLayout({ ...layout, blocks });
    setSelected((shown[position + 1] ?? shown[position - 1])?.id ?? null);
  }

  function save(page: PageLayout | null, glob: GlobalLayout | null) {
    setError(null);
    startTransition(async () => {
      const [a, b] = await Promise.all([
        savePageLayoutAction("overview", page),
        saveGlobalLayoutAction(glob),
      ]);
      const failed = !a.ok ? a : !b.ok ? b : null;
      if (failed && !failed.ok) {
        setError(failed.error);
        return;
      }
      const nextPage = page ?? DEFAULT_LAYOUTS.overview;
      const nextGlobal = glob ?? DEFAULT_GLOBAL_LAYOUT;
      setLayout(nextPage);
      setSavedLayout(nextPage);
      setGlobal(nextGlobal);
      setSavedGlobal(nextGlobal);
      toast.success(page ? t("saved") : t("resetDone"));
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {/* On a phone only the buttons stick: the preview needs the room. */}
      <div
        className={cn(
          "contents sm:-my-2 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-2 sm:py-2",
          stickyBar && "sm:bg-background sm:sticky sm:top-14 sm:z-20",
        )}
      >
        <div role="group" aria-label={t("preview.view")} className="bg-muted flex rounded-lg p-1 max-sm:self-start">
          {(["large", "phone"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cn(
                "focus-visible:ring-ring/50 h-8 rounded-md px-3 text-sm outline-none focus-visible:ring-3 pointer-coarse:h-11",
                view === v ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(`preview.${v}`)}
            </button>
          ))}
        </div>
        <div
          className={cn(
            "flex flex-wrap items-center gap-2",
            stickyBar && "max-sm:bg-background max-sm:sticky max-sm:top-14 max-sm:z-20 max-sm:-my-2 max-sm:py-2",
          )}
        >
          <Button type="button" variant="outline" onClick={() => setDialog("versions")} className="pointer-coarse:h-11">
            <History aria-hidden />
            {t("versions.open")}
          </Button>
          {dirty && (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setLayout(savedLayout);
                setGlobal(savedGlobal);
              }}
              className="pointer-coarse:h-11"
            >
              {t("discard")}
            </Button>
          )}
          <Button
            type="button"
            disabled={pending || !dirty}
            onClick={() => save(layout, global)}
            className="pointer-coarse:h-11"
          >
            {pending ? t("saving") : t("save")}
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-destructive w-full text-sm">
            {tErr(error)}
          </p>
        )}
      </div>

      {/* A column of flex items below `lg`: the panel sticks to the bottom of the
          screen for as long as the preview is behind it. */}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,19rem)] lg:items-start lg:gap-5">
        <LayoutCanvas
          layout={layout}
          view={view}
          selected={current?.id ?? null}
          name={name}
          onSelect={setSelected}
          onChange={setLayout}
        />

        <div
          className={cn(
            "contents lg:sticky lg:flex lg:flex-col lg:gap-4 lg:overflow-y-auto",
            stickyBar ? "lg:top-30 lg:max-h-[calc(100dvh-8.5rem)]" : "lg:top-4 lg:max-h-[calc(100dvh-2rem)]",
          )}
        >
          {current && (
            <section
              aria-labelledby="layout-block"
              className={cn(
                CARD,
                "flex flex-col gap-3 max-lg:sticky max-lg:bottom-[calc(var(--bottom-nav)+0.5rem)] max-lg:z-10 max-lg:shadow-lg lg:gap-4",
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <h3 id="layout-block" className="min-w-0 text-base font-semibold">
                  {name(current)}
                </h3>
                <p aria-live="polite" className="text-muted-foreground shrink-0 text-xs leading-6 tabular-nums">
                  {t("blocks.position", { position: position + 1, count: shown.length })}
                </p>
              </div>
              <div role="group" aria-label={t("blocks.width")} className="grid grid-cols-4 gap-1.5">
                {WIDTHS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    aria-label={t(`blocks.widths.${w}`)}
                    aria-pressed={current.width === w}
                    onClick={() => patchBlock(current.id, { width: w })}
                    className={cn(
                      "focus-visible:ring-ring/50 h-9 rounded-lg border text-sm font-medium tabular-nums outline-none focus-visible:ring-3 pointer-coarse:h-11",
                      current.width === w ? "border-primary bg-primary/10" : "hover:bg-muted",
                    )}
                  >
                    {WIDTH_LABEL[w]}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-1.5 lg:grid-cols-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={position === 0}
                  onClick={() => setLayout(moveVisibleBlock(layout, current.id, -1))}
                  className="pointer-coarse:h-11"
                >
                  <ArrowUp aria-hidden />
                  {t("blocks.up")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={position === shown.length - 1}
                  onClick={() => setLayout(moveVisibleBlock(layout, current.id, 1))}
                  className="pointer-coarse:h-11"
                >
                  <ArrowDown aria-hidden />
                  {t("blocks.down")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    takeOff(layout.blocks.map((b) => (b.id === current.id ? { ...b, visible: false } : b)))
                  }
                  className="lg:col-span-2 pointer-coarse:h-11"
                >
                  <EyeOff aria-hidden />
                  {t("blocks.hide")}
                </Button>
              </div>
              <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
                <input
                  type="checkbox"
                  className="accent-primary size-4 pointer-coarse:size-5"
                  checked={current.mobile}
                  onChange={(e) => patchBlock(current.id, { mobile: e.target.checked })}
                />
                {t("blocks.mobile")}
              </label>
              {isCustomBlock(current) && (
                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setDialog("content")}
                    className="pointer-coarse:h-11"
                  >
                    <Pencil aria-hidden />
                    {t("custom.edit")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => takeOff(layout.blocks.filter((b) => b.id !== current.id))}
                    className="text-destructive pointer-coarse:h-11"
                  >
                    <Trash2 aria-hidden />
                    {t("custom.remove")}
                  </Button>
                </div>
              )}
            </section>
          )}

          <section aria-labelledby="layout-hidden" className={cn(CARD, "flex flex-col gap-3")}>
            <h3 id="layout-hidden" className="text-sm font-semibold">
              {t("blocks.add")}
            </h3>
            <div className="flex flex-wrap gap-2">
              {hidden.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    patchBlock(b.id, { visible: true });
                    setSelected(b.id);
                  }}
                  className="hover:bg-muted focus-visible:ring-ring/50 border-muted-foreground/60 inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-dashed px-2.5 py-1 text-left text-sm outline-none focus-visible:ring-3 pointer-coarse:min-h-11"
                >
                  <Plus aria-hidden className="size-3.5 shrink-0" />
                  {name(b)}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1.5 border-t pt-3">
              {(["text", "image"] as const).map((kind) => (
                <Button
                  key={kind}
                  type="button"
                  variant="outline"
                  disabled={customCount >= MAX_CUSTOM_BLOCKS}
                  onClick={() => add(kind)}
                  className="pointer-coarse:h-11"
                >
                  {kind === "text" ? <StickyNote aria-hidden /> : <ImagePlus aria-hidden />}
                  {t(kind === "text" ? "custom.addText" : "custom.addImage")}
                </Button>
              ))}
            </div>
            <p className="text-muted-foreground text-xs">{t("custom.limit", { max: MAX_CUSTOM_BLOCKS })}</p>
          </section>
        </div>
      </div>

      <fieldset className={cn(CARD, "grid gap-5 md:grid-cols-3")}>
        <legend className="sr-only">{t("global.title")}</legend>
        <h3 className="text-sm font-semibold md:col-span-3">{t("global.title")}</h3>
        <Choice
          label={t("global.width")}
          options={CONTENT_WIDTHS.map((w) => ({ value: w, label: t(`global.widths.${w}`) }))}
          value={global.width}
          onChange={(width) => setGlobal({ ...global, width })}
        />
        <Choice
          label={t("global.density")}
          options={DENSITIES.map((d) => ({ value: d, label: t(`global.densities.${d}`) }))}
          value={global.density}
          onChange={(density) => setGlobal({ ...global, density })}
        />
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">{t("global.tabs")}</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {OPTIONAL_TABS.map((tab) => (
              <label key={tab} className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
                <input
                  type="checkbox"
                  className="accent-primary size-4 pointer-coarse:size-5"
                  checked={!global.hiddenTabs.includes(tab)}
                  onChange={(e) =>
                    setGlobal({
                      ...global,
                      hiddenTabs: e.target.checked
                        ? global.hiddenTabs.filter((x) => x !== tab)
                        : [...global.hiddenTabs, tab],
                    })
                  }
                />
                {t(`global.tabNames.${tab}`)}
              </label>
            ))}
          </div>
          <p className="text-muted-foreground text-xs leading-5">{t("global.tabsHelp")}</p>
        </div>
      </fieldset>

      {!isDefault && (
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => save(null, null)}
          className="self-start pointer-coarse:h-11"
        >
          {t("reset")}
        </Button>
      )}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          {dialog === "versions" && (
            <Versions
              versions={versions}
              onLoad={(v) => {
                setLayout(v.layout);
                setDialog(null);
                toast(t("versions.loaded"));
              }}
            />
          )}
          {dialog === "content" && current?.content && (
            <>
              <DialogHeader>
                <DialogTitle>{t(current.content.kind === "text" ? "custom.textName" : "custom.imageName")}</DialogTitle>
              </DialogHeader>
              <BlockContentEditor
                content={current.content}
                onChange={(content) => patchBlock(current.id, { content })}
              />
              <Button type="button" onClick={() => setDialog(null)} className="w-fit pointer-coarse:h-11">
                {t("custom.close")}
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      <p className="text-sm font-medium">{label}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              "rounded-lg border px-3 py-2 text-sm transition-colors pointer-coarse:py-3",
              value === o.value
                ? "border-foreground font-medium"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Earlier arrangements; loading one only changes the editor. */
function Versions({
  versions,
  onLoad,
}: {
  versions: LayoutVersion[];
  onLoad: (v: LayoutVersion) => void;
}) {
  const t = useTranslations("Admin.layout.versions");
  const format = useFormatter();
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("title")}</DialogTitle>
        <DialogDescription>{t("intro", { max: MAX_VERSIONS })}</DialogDescription>
      </DialogHeader>
      {versions.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("empty")}</p>
      ) : (
        <ul className="divide-y">
          {versions.map((v) => (
            <li
              key={v.savedAt}
              className="flex items-center justify-between gap-3 py-2"
            >
              <span className="min-w-0 text-sm" suppressHydrationWarning>
                <time dateTime={new Date(v.savedAt).toISOString()}>
                  {format.dateTime(new Date(v.savedAt), {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </time>
                <span className="text-muted-foreground">
                  {" "}
                  · {t("blocks", { count: visibleBlocks(v.layout).length })}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onLoad(v)}
                className="shrink-0 pointer-coarse:h-11"
              >
                {t("load")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
