"use client";

import { useState, useTransition, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";

import {
  saveGlobalLayoutAction,
  savePageLayoutAction,
  type AdminErrorCode,
} from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/button";
import {
  BLOCK_WIDTHS,
  CONTENT_WIDTHS,
  DEFAULT_GLOBAL_LAYOUT,
  DEFAULT_LAYOUTS,
  DENSITIES,
  OPTIONAL_TABS,
  WIDTH_COLUMNS,
  moveBlock,
  packRows,
  visibleBlocks,
  type Block,
  type BlockWidth,
  type GlobalLayout,
  type PageLayout,
} from "@/lib/page-layout";
import { cn } from "@/lib/utils";

import { SELECT } from "./form-classes";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function LayoutEditor({
  initialPage,
  initialGlobal,
}: {
  initialPage: PageLayout;
  initialGlobal: GlobalLayout;
}) {
  const t = useTranslations("Admin.layout");
  const tErr = useTranslations("Admin.errors");
  const router = useRouter();
  const [layout, setLayout] = useState(initialPage);
  const [savedLayout, setSavedLayout] = useState(initialPage);
  const [global, setGlobal] = useState(initialGlobal);
  const [savedGlobal, setSavedGlobal] = useState(initialGlobal);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [error, setError] = useState<AdminErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  const dirty = !same(layout, savedLayout) || !same(global, savedGlobal);
  const isDefault = same(layout, DEFAULT_LAYOUTS.overview) && same(global, DEFAULT_GLOBAL_LAYOUT);

  function patchBlock(i: number, patch: Partial<Block>) {
    setLayout({ ...layout, blocks: layout.blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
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

  function onDrop(e: DragEvent, to: number) {
    e.preventDefault();
    if (dragFrom !== null) setLayout(moveBlock(layout, dragFrom, to));
    setDragFrom(null);
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
      <div className="flex min-w-0 flex-col gap-6">
        <fieldset className="bg-card flex flex-col gap-5 rounded-xl border p-4 sm:p-6">
          <legend className="sr-only">{t("global.title")}</legend>
          <h3 className="text-sm font-semibold">{t("global.title")}</h3>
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

        <div className="bg-card flex flex-col gap-4 rounded-xl border p-4 sm:p-6">
          <div>
            <h3 className="text-sm font-semibold">{t("blocks.title")}</h3>
            <p className="text-muted-foreground mt-1 text-sm leading-6">{t("blocks.intro")}</p>
          </div>
          <ol className="flex flex-col gap-2">
            {layout.blocks.map((b, i) => (
              <li
                key={b.id}
                draggable
                onDragStart={() => setDragFrom(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => onDrop(e, i)}
                onDragEnd={() => setDragFrom(null)}
                className={cn(
                  "flex flex-col gap-3 rounded-lg border p-3 xl:flex-row xl:items-center",
                  !b.visible && "bg-muted/50",
                  dragFrom === i && "opacity-50",
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <GripVertical aria-hidden className="text-muted-foreground hidden size-4 shrink-0 cursor-grab pointer-fine:block" />
                  <div className="flex shrink-0 gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("blocks.up", { name: t(`blocks.names.${b.id}`) })}
                      disabled={i === 0}
                      onClick={() => setLayout(moveBlock(layout, i, i - 1))}
                      className="pointer-coarse:size-11"
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("blocks.down", { name: t(`blocks.names.${b.id}`) })}
                      disabled={i === layout.blocks.length - 1}
                      onClick={() => setLayout(moveBlock(layout, i, i + 1))}
                      className="pointer-coarse:size-11"
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                  </div>
                  <span className={cn("truncate text-sm font-medium", !b.visible && "text-muted-foreground")}>
                    {t(`blocks.names.${b.id}`)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
                    <input
                      type="checkbox"
                      className="accent-primary size-4 pointer-coarse:size-5"
                      checked={b.visible}
                      onChange={(e) => patchBlock(i, { visible: e.target.checked })}
                    />
                    {t("blocks.visible")}
                  </label>
                  <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
                    <input
                      type="checkbox"
                      className="accent-primary size-4 pointer-coarse:size-5"
                      checked={b.mobile}
                      disabled={!b.visible}
                      onChange={(e) => patchBlock(i, { mobile: e.target.checked })}
                    />
                    {t("blocks.mobile")}
                  </label>
                  <select
                    aria-label={t("blocks.widthOf", { name: t(`blocks.names.${b.id}`) })}
                    className={cn(SELECT, "w-auto")}
                    value={b.width}
                    disabled={!b.visible}
                    onChange={(e) => patchBlock(i, { width: e.target.value as BlockWidth })}
                  >
                    {BLOCK_WIDTHS.map((w) => (
                      <option key={w} value={w}>
                        {t(`blocks.widths.${w}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-20 lg:self-start" aria-label={t("preview.title")}>
        <h3 className="text-sm font-semibold">{t("preview.title")}</h3>
        <Schematic layout={layout} />
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {tErr(error)}
          </p>
        )}
        <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
          <Button type="button" disabled={pending || !dirty} onClick={() => save(layout, global)} className="pointer-coarse:h-11">
            {pending ? t("saving") : t("save")}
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
          {!isDefault && (
            <Button type="button" variant="ghost" disabled={pending} onClick={() => save(null, null)} className="pointer-coarse:h-11">
              {t("reset")}
            </Button>
          )}
        </div>
      </aside>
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
              value === o.value ? "border-foreground font-medium" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Boxes standing for the blocks, on a large screen and on a phone. */
function Schematic({ layout }: { layout: PageLayout }) {
  const t = useTranslations("Admin.layout");
  const shown = visibleBlocks(layout);
  const rows = packRows(shown);
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <div>
        <p className="text-muted-foreground mb-2 text-xs">{t("preview.large")}</p>
        <div className="bg-muted/40 flex flex-col gap-1.5 rounded-lg border p-2">
          {rows.map((row, i) => (
            <div key={i} className="grid grid-cols-6 gap-1.5">
              {row.map((b) => (
                <div
                  key={b.id}
                  style={{ gridColumn: `span ${WIDTH_COLUMNS[b.width]} / span ${WIDTH_COLUMNS[b.width]}` }}
                  className="bg-card truncate rounded border px-1.5 py-2 text-[10px] leading-3"
                >
                  {t(`blocks.names.${b.id}`)}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div>
        <p className="text-muted-foreground mb-2 text-xs">{t("preview.phone")}</p>
        <div className="bg-muted/40 mx-auto flex w-28 flex-col gap-1 rounded-lg border p-1.5">
          {shown
            .filter((b) => b.mobile)
            .map((b) => (
              <div key={b.id} className="bg-card truncate rounded border px-1 py-1.5 text-[9px] leading-3">
                {t(`blocks.names.${b.id}`)}
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
