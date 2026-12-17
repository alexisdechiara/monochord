"use client";

import { useState, useTransition, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  ImagePlus,
  Pencil,
  StickyNote,
  Trash2,
} from "lucide-react";

import {
  saveGlobalLayoutAction,
  savePageLayoutAction,
  type AdminErrorCode,
} from "@/app/(app)/admin/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  BLOCK_WIDTHS,
  CONTENT_WIDTHS,
  DEFAULT_GLOBAL_LAYOUT,
  DEFAULT_LAYOUTS,
  DENSITIES,
  MAX_CUSTOM_BLOCKS,
  MAX_UPLOAD_BYTES,
  MAX_VERSIONS,
  OPTIONAL_TABS,
  WIDTH_COLUMNS,
  addCustomBlock,
  isCustomBlock,
  moveBlock,
  packRows,
  visibleBlocks,
  type Block,
  type BlockContent,
  type BlockWidth,
  type GlobalLayout,
  type LayoutVersion,
  type PageLayout,
} from "@/lib/page-layout";
import { cn } from "@/lib/utils";

import { INPUT, SELECT } from "./form-classes";

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

type Named = (b: Block) => string;

export function LayoutEditor({
  initialPage,
  initialGlobal,
  versions,
}: {
  initialPage: PageLayout;
  initialGlobal: GlobalLayout;
  /** Earlier arrangements, newest first. */
  versions: LayoutVersion[];
}) {
  const t = useTranslations("Admin.layout");
  const tErr = useTranslations("Admin.errors");
  const router = useRouter();
  const [layout, setLayout] = useState(initialPage);
  const [savedLayout, setSavedLayout] = useState(initialPage);
  const [global, setGlobal] = useState(initialGlobal);
  const [savedGlobal, setSavedGlobal] = useState(initialGlobal);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<AdminErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  const dirty = !same(layout, savedLayout) || !same(global, savedGlobal);
  const isDefault =
    same(layout, DEFAULT_LAYOUTS.overview) &&
    same(global, DEFAULT_GLOBAL_LAYOUT);

  function patchBlock(i: number, patch: Partial<Block>) {
    setLayout({
      ...layout,
      blocks: layout.blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)),
    });
  }

  const name: Named = (b) => {
    if (!isCustomBlock(b)) return t(`blocks.names.${b.id}`);
    const c = b.content;
    if (c?.kind === "text") return c.title || t("custom.textName");
    return c?.caption || c?.alt || t("custom.imageName");
  };
  const customCount = layout.blocks.filter(isCustomBlock).length;

  function add(kind: "text" | "image") {
    const next = addCustomBlock(layout, kind);
    setLayout(next);
    setEditing(next.blocks[next.blocks.length - 1].id);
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
            options={CONTENT_WIDTHS.map((w) => ({
              value: w,
              label: t(`global.widths.${w}`),
            }))}
            value={global.width}
            onChange={(width) => setGlobal({ ...global, width })}
          />
          <Choice
            label={t("global.density")}
            options={DENSITIES.map((d) => ({
              value: d,
              label: t(`global.densities.${d}`),
            }))}
            value={global.density}
            onChange={(density) => setGlobal({ ...global, density })}
          />
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">{t("global.tabs")}</p>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {OPTIONAL_TABS.map((tab) => (
                <label
                  key={tab}
                  className="flex items-center gap-2 text-sm pointer-coarse:min-h-11"
                >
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
            <p className="text-muted-foreground text-xs leading-5">
              {t("global.tabsHelp")}
            </p>
          </div>
        </fieldset>

        <div className="bg-card flex flex-col gap-4 rounded-xl border p-4 sm:p-6">
          <div>
            <h3 className="text-sm font-semibold">{t("blocks.title")}</h3>
            <p className="text-muted-foreground mt-1 text-sm leading-6">
              {t("blocks.intro")}
            </p>
          </div>
          <ol className="flex flex-col gap-2">
            {layout.blocks.map((b, i) => (
              <li
                key={b.id}
                draggable={editing !== b.id}
                onDragStart={() => setDragFrom(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => onDrop(e, i)}
                onDragEnd={() => setDragFrom(null)}
                data-layout-block={b.id}
                className={cn(
                  "flex flex-col gap-3 rounded-lg border p-3",
                  !b.visible && "bg-muted/50",
                  dragFrom === i && "opacity-50",
                )}
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="flex min-w-0 flex-[1_1_14rem] items-center gap-2">
                    <GripVertical
                      aria-hidden
                      className="text-muted-foreground hidden size-4 shrink-0 cursor-grab pointer-fine:block"
                    />
                    <div className="flex shrink-0 gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("blocks.up", { name: name(b) })}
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
                        aria-label={t("blocks.down", { name: name(b) })}
                        disabled={i === layout.blocks.length - 1}
                        onClick={() => setLayout(moveBlock(layout, i, i + 1))}
                        className="pointer-coarse:size-11"
                      >
                        <ArrowDown aria-hidden />
                      </Button>
                    </div>
                    {isCustomBlock(b) &&
                      (b.content?.kind === "image" ? (
                        <ImagePlus
                          aria-hidden
                          className="text-muted-foreground size-4 shrink-0"
                        />
                      ) : (
                        <StickyNote
                          aria-hidden
                          className="text-muted-foreground size-4 shrink-0"
                        />
                      ))}
                    <span
                      className={cn(
                        "truncate text-sm font-medium",
                        !b.visible && "text-muted-foreground",
                      )}
                    >
                      {name(b)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
                      <input
                        type="checkbox"
                        className="accent-primary size-4 pointer-coarse:size-5"
                        checked={b.visible}
                        onChange={(e) =>
                          patchBlock(i, { visible: e.target.checked })
                        }
                      />
                      {t("blocks.visible")}
                    </label>
                    <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
                      <input
                        type="checkbox"
                        className="accent-primary size-4 pointer-coarse:size-5"
                        checked={b.mobile}
                        disabled={!b.visible}
                        onChange={(e) =>
                          patchBlock(i, { mobile: e.target.checked })
                        }
                      />
                      {t("blocks.mobile")}
                    </label>
                    <select
                      aria-label={t("blocks.widthOf", { name: name(b) })}
                      className={cn(SELECT, "w-auto")}
                      value={b.width}
                      disabled={!b.visible}
                      onChange={(e) =>
                        patchBlock(i, { width: e.target.value as BlockWidth })
                      }
                    >
                      {BLOCK_WIDTHS.map((w) => (
                        <option key={w} value={w}>
                          {t(`blocks.widths.${w}`)}
                        </option>
                      ))}
                    </select>
                    {isCustomBlock(b) && (
                      <div className="flex gap-1">
                        <Button
                          type="button"
                          variant={editing === b.id ? "secondary" : "ghost"}
                          size="icon-sm"
                          aria-label={t("custom.edit", { name: name(b) })}
                          aria-expanded={editing === b.id}
                          onClick={() =>
                            setEditing(editing === b.id ? null : b.id)
                          }
                          className="pointer-coarse:size-11"
                        >
                          <Pencil aria-hidden />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t("custom.remove", { name: name(b) })}
                          onClick={() => {
                            setLayout({
                              ...layout,
                              blocks: layout.blocks.filter(
                                (x) => x.id !== b.id,
                              ),
                            });
                            if (editing === b.id) setEditing(null);
                          }}
                          className="text-destructive pointer-coarse:size-11"
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
                {editing === b.id && b.content && (
                  <ContentEditor
                    id={b.id}
                    content={b.content}
                    onChange={(content) => patchBlock(i, { content })}
                    onClose={() => setEditing(null)}
                  />
                )}
              </li>
            ))}
          </ol>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <Button
              type="button"
              variant="outline"
              disabled={customCount >= MAX_CUSTOM_BLOCKS}
              onClick={() => add("text")}
              className="pointer-coarse:h-11"
            >
              <StickyNote aria-hidden />
              {t("custom.addText")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={customCount >= MAX_CUSTOM_BLOCKS}
              onClick={() => add("image")}
              className="pointer-coarse:h-11"
            >
              <ImagePlus aria-hidden />
              {t("custom.addImage")}
            </Button>
            <p className="text-muted-foreground text-xs">
              {t("custom.limit", { max: MAX_CUSTOM_BLOCKS })}
            </p>
          </div>
        </div>

        <Versions
          versions={versions}
          onLoad={(v) => {
            setLayout(v.layout);
            setEditing(null);
            toast(t("versions.loaded"));
          }}
        />
      </div>

      <aside
        className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-20 lg:self-start"
        aria-label={t("preview.title")}
      >
        <h3 className="text-sm font-semibold">{t("preview.title")}</h3>
        <Schematic layout={layout} name={name} />
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {tErr(error)}
          </p>
        )}
        <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
          <Button
            type="button"
            disabled={pending || !dirty}
            onClick={() => save(layout, global)}
            className="pointer-coarse:h-11"
          >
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
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => save(null, null)}
              className="pointer-coarse:h-11"
            >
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

/** Boxes standing for the blocks, on a large screen and on a phone. */
function Schematic({ layout, name }: { layout: PageLayout; name: Named }) {
  const t = useTranslations("Admin.layout");
  const shown = visibleBlocks(layout);
  const rows = packRows(shown);
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <div>
        <p className="text-muted-foreground mb-2 text-xs">
          {t("preview.large")}
        </p>
        <div className="bg-muted/40 flex flex-col gap-1.5 rounded-lg border p-2">
          {rows.map((row, i) => (
            <div key={i} className="grid grid-cols-6 gap-1.5">
              {row.map((b) => (
                <div
                  key={b.id}
                  style={{
                    gridColumn: `span ${WIDTH_COLUMNS[b.width]} / span ${WIDTH_COLUMNS[b.width]}`,
                  }}
                  className="bg-card truncate rounded border px-1.5 py-2 text-[10px] leading-3"
                >
                  {name(b)}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div>
        <p className="text-muted-foreground mb-2 text-xs">
          {t("preview.phone")}
        </p>
        <div className="bg-muted/40 mx-auto flex w-28 flex-col gap-1 rounded-lg border p-1.5">
          {shown
            .filter((b) => b.mobile)
            .map((b) => (
              <div
                key={b.id}
                className="bg-card truncate rounded border px-1 py-1.5 text-[9px] leading-3"
              >
                {name(b)}
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}

const UPLOAD_ERRORS = ["tooBig", "notImage", "notOwner"] as const;
type UploadErrorCode = (typeof UPLOAD_ERRORS)[number] | "failed";

/** Fields of a note or a picture block. */
function ContentEditor({
  id,
  content,
  onChange,
  onClose,
}: {
  id: string;
  content: BlockContent;
  onChange: (c: BlockContent) => void;
  onClose: () => void;
}) {
  const t = useTranslations("Admin.layout.custom");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<UploadErrorCode | null>(null);

  async function upload(file: File | undefined) {
    if (!file || content.kind !== "image") return;
    setUploadError(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError("tooBig");
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/admin/media", { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as {
        id?: string;
        error?: string;
      };
      if (res.ok && json.id) onChange({ ...content, media: json.id });
      else
        setUploadError(
          (UPLOAD_ERRORS as readonly string[]).includes(json.error ?? "")
            ? (json.error as UploadErrorCode)
            : "failed",
        );
    } catch {
      setUploadError("failed");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="bg-muted/30 flex flex-col gap-4 rounded-md border p-3 sm:p-4">
      {content.kind === "text" ? (
        <>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("title")}
            <input
              className={INPUT}
              value={content.title}
              maxLength={80}
              onChange={(e) => onChange({ ...content, title: e.target.value })}
            />
          </label>
          <div className="flex flex-col gap-1.5">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("body")}
              <textarea
                className={cn(
                  INPUT,
                  "h-auto min-h-32 py-2 leading-6 pointer-coarse:h-auto",
                )}
                value={content.body}
                maxLength={4000}
                rows={6}
                aria-describedby={`${id}-body-help`}
                onChange={(e) => onChange({ ...content, body: e.target.value })}
              />
            </label>
            <span
              id={`${id}-body-help`}
              className="text-muted-foreground text-xs"
            >
              {t("bodyHelp")}
            </span>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="bg-muted flex aspect-video w-full shrink-0 items-center justify-center overflow-hidden rounded-md border sm:w-48">
              {content.media ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/media/${content.media}`}
                  alt=""
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-muted-foreground px-2 text-center text-xs">
                  {t("noPicture")}
                </span>
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <label
                className={cn(
                  buttonVariants({ variant: "outline" }),
                  "relative w-fit cursor-pointer pointer-coarse:h-11 focus-within:ring-ring/50 focus-within:ring-3",
                  uploading && "pointer-events-none opacity-60",
                )}
              >
                <ImagePlus aria-hidden />
                {uploading
                  ? t("uploading")
                  : content.media
                    ? t("replace")
                    : t("choose")}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                  className="sr-only"
                  disabled={uploading}
                  onChange={(e) => {
                    void upload(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              {uploading && (
                <p role="status" className="sr-only">
                  {t("uploading")}
                </p>
              )}
              {uploadError && (
                <p role="alert" className="text-destructive text-sm">
                  {t(`uploadErrors.${uploadError}`)}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("alt")}
              <input
                className={INPUT}
                value={content.alt}
                maxLength={200}
                aria-describedby={`${id}-alt-help`}
                onChange={(e) => onChange({ ...content, alt: e.target.value })}
              />
            </label>
            <span
              id={`${id}-alt-help`}
              className="text-muted-foreground text-xs"
            >
              {t("altHelp")}
            </span>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("caption")}
            <input
              className={INPUT}
              value={content.caption}
              maxLength={200}
              onChange={(e) =>
                onChange({ ...content, caption: e.target.value })
              }
            />
          </label>
        </>
      )}
      <Button
        type="button"
        variant="secondary"
        onClick={onClose}
        className="w-fit pointer-coarse:h-11"
      >
        {t("close")}
      </Button>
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
    <section
      aria-labelledby="layout-versions"
      className="bg-card flex flex-col gap-3 rounded-xl border p-4 sm:p-6"
    >
      <div>
        <h3 id="layout-versions" className="text-sm font-semibold">
          {t("title")}
        </h3>
        <p className="text-muted-foreground mt-1 text-sm leading-6">
          {t("intro", { max: MAX_VERSIONS })}
        </p>
      </div>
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
    </section>
  );
}
