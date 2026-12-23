"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { ImagePlus } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { MAX_UPLOAD_BYTES, type BlockContent } from "@/lib/page-layout";
import { cn } from "@/lib/utils";

import { INPUT } from "./form-classes";

const UPLOAD_ERRORS = ["tooBig", "notImage", "notOwner"] as const;
type UploadErrorCode = (typeof UPLOAD_ERRORS)[number] | "failed";

/** Fields of a note or a picture block. */
export function BlockContentEditor({
  content,
  onChange,
}: {
  content: BlockContent;
  onChange: (c: BlockContent) => void;
}) {
  const t = useTranslations("Admin.layout.custom");
  const id = useId();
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
    <div className="flex flex-col gap-4">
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
    </div>
  );
}
