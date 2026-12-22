import type { ReactNode } from "react";

import { WIDTH_CLASS, isCustomBlock, isEmptyCustomBlock, visibleBlocks, type PageLayout } from "@/lib/page-layout";
import { CustomBlock } from "@/components/achordion/custom-block";
import { cn } from "@/lib/utils";

/**
 * Lays out a profile page's blocks in the order and widths the owner
 * chose (Admin › Layout): one column on phones, rows of sixths from
 * the large breakpoint. A row left short (a card with no data renders
 * nothing, sometimes only after streaming) is filled by its other blocks. Blocks without content are skipped; the owner's
 * own notes and pictures render through <CustomBlock>.
 */
export function BlockGrid({
  layout,
  blocks,
}: {
  layout: PageLayout;
  blocks: Partial<Record<string, ReactNode>>;
}) {
  return (
    <div className="grid grid-cols-1 gap-(--page-gap) lg:flex lg:flex-wrap">
      {visibleBlocks(layout).map((b) => {
        const content = isCustomBlock(b)
          ? isEmptyCustomBlock(b) ? null : <CustomBlock block={b} />
          : blocks[b.id];
        if (content == null || content === false) return null;
        return (
          <div
            key={b.id}
            data-block={b.id}
            className={cn("min-w-0 empty:hidden [&>section]:h-full", WIDTH_CLASS[b.width], !b.mobile && "hidden lg:block")}
          >
            {content}
          </div>
        );
      })}
    </div>
  );
}
