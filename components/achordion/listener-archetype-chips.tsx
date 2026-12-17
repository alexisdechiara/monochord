import { getListenerArchetypes } from "@/lib/listener-archetypes";
import type { Archetype } from "@/lib/listener-portrait";
import { getFormatter, getTranslations } from "next-intl/server";
import { IconTooltip } from "@/components/ui/icon-tooltip";

/**
 * Listener-archetype chip strip on the profile header: 0–3 small
 * personality tags ("Night owl", "Discoverer"…), each with a tooltip
 * explaining the signal behind it. Renders nothing when no archetype
 * qualifies.
 */
export async function ListenerArchetypeChips({
  name,
  archetypes: given,
}: {
  name: string;
  /** Computed from the history; ListenBrainz statistics otherwise. */
  archetypes?: Archetype[];
}) {
  const archetypes = given ?? (await getListenerArchetypes(name));
  if (archetypes.length === 0) return null;
  const [t, format] = await Promise.all([
    getTranslations("Archetypes"),
    getFormatter(),
  ]);
  const hourLabel = (hour: number) =>
    format.dateTime(new Date(Date.UTC(2000, 0, 1, hour)), {
      hour: "numeric",
      timeZone: "UTC",
    });

  // Render bare `<li>` elements (no outer `<ul>`) so the caller
  // can compose multiple chip sources into one shared list. The
  // parent decides spacing + wrapping; we just contribute items.
  // Each chip wraps its rich tooltip in `<IconTooltip>` for a
  // CSS-only hover/focus bubble — the native `title` attribute
  // is too slow + plain to do the explanation justice.
  return (
    <>
      {archetypes.map((a) => {
        const label = t(`${a.id}.label`);
        const why = t(`${a.id}.why`, {
          ...a.params,
          hour: a.params?.hour !== undefined ? hourLabel(a.params.hour) : "",
        });
        return (
        <li key={a.id} className="inline-flex">
          <IconTooltip
            side="top"
            align="center"
            label={
              <span className="block max-w-[260px] whitespace-normal text-left text-xs leading-snug normal-case tracking-normal">
                <span className="block font-semibold">{label}</span>
                <span className="text-background/70 mt-0.5 block text-[11px] leading-4">
                  {why}
                </span>
              </span>
            }
            className={
              a.tone === "primary"
                ? "bg-primary/15 text-primary h-6 items-center rounded-full px-2.5 text-[11px] font-medium"
                : "bg-muted text-muted-foreground h-6 items-center rounded-full px-2.5 text-[11px] font-medium"
            }
          >
            {label}
          </IconTooltip>
        </li>
        );
      })}
    </>
  );
}
