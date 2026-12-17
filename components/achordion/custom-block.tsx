import { paragraphs, type Block } from "@/lib/page-layout";

/**
 * A note or a picture the owner added in Admin › Layout. Plain text
 * only (never HTML); pictures are the owner's uploads, served as AVIF
 * or WebP by /media/<id>. Renders nothing while a block is still empty.
 */
export function CustomBlock({ block }: { block: Block }) {
  const c = block.content;
  if (!c) return null;
  const shell = "border-border/60 bg-card flex min-w-0 flex-col overflow-hidden rounded-xl border";

  if (c.kind === "text") {
    const paras = paragraphs(c.body);
    if (!c.title && paras.length === 0) return null;
    return (
      <section
        id={block.id}
        aria-labelledby={c.title ? `${block.id}-title` : undefined}
        className={`${shell} gap-3 p-4 sm:p-5`}
      >
        {c.title && (
          <h2 id={`${block.id}-title`} className="text-[15px] leading-5 font-semibold">
            {c.title}
          </h2>
        )}
        {paras.map((p, i) => (
          <p key={i} className="text-sm leading-6 break-words whitespace-pre-line">
            {p}
          </p>
        ))}
      </section>
    );
  }

  if (!c.media) return null;
  return (
    <figure id={block.id} className={`${shell} m-0`}>
      {/* The owner's own upload, already resized and converted: no optimizer needed. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/media/${c.media}`}
        alt={c.alt}
        loading="lazy"
        decoding="async"
        className="block h-auto w-full"
      />
      {c.caption && (
        <figcaption className="text-muted-foreground px-4 py-3 text-xs leading-5 sm:px-5">{c.caption}</figcaption>
      )}
    </figure>
  );
}
