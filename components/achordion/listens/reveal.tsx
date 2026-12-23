"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Rows shown on demand. With a `summary` the button sits at its right
 * and the rows open below; without one the button comes after them.
 */
export function Reveal({
  more,
  less,
  summary,
  folded,
  children,
}: {
  more: string;
  less: string;
  summary?: ReactNode;
  /** What stands in for the rows while they are hidden. */
  folded?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const rows = <div id={id}>{open ? children : folded}</div>;
  const button = (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={id}
      onClick={() => setOpen((v) => !v)}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg text-sm font-medium pointer-coarse:min-h-11",
        summary ? "bg-background border-border/60 hover:bg-muted h-9 border px-3" : "text-primary py-3 hover:underline",
      )}
    >
      {open ? less : more}
      <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
    </button>
  );
  if (!summary) {
    return (
      <>
        {rows}
        {button}
      </>
    );
  }
  return (
    <>
      <div className="bg-primary/8 -mx-2 my-2 flex items-center gap-3 rounded-lg p-2">
        {summary}
        {button}
      </div>
      {rows}
    </>
  );
}
