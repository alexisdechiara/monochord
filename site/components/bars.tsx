import { cn } from "@/lib/utils";

/** Small bar chart in the main colour; `values` are percentages. */
export function Bars({ values, className }: { values: number[]; className?: string }) {
  return (
    <div aria-hidden className={cn("flex items-end gap-1", className)}>
      {values.map((v, i) => (
        <span key={i} className="bg-primary min-w-0 flex-1 rounded-sm" style={{ height: `${v}%` }} />
      ))}
    </div>
  );
}
