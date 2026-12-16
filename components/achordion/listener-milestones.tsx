import { getListenerMilestones, type MilestoneId } from "@/lib/listener-milestones";
import { getFormatter, getTranslations } from "next-intl/server";
import { IconTooltip } from "@/components/ui/icon-tooltip";

/**
 * Listener-milestone chip strip on the profile header: total plays,
 * distinct artists, current streak, listening-since year. Renders
 * nothing when no milestone clears its threshold.
 */
export async function ListenerMilestones({
  name,
  omit = [],
}: {
  name: string;
  /** Milestones shown elsewhere on the page. */
  omit?: MilestoneId[];
}) {
  const milestones = (await getListenerMilestones(name)).filter((m) => !omit.includes(m.id));
  if (milestones.length === 0) return null;
  const [t, format] = await Promise.all([
    getTranslations("Milestones"),
    getFormatter(),
  ]);
  const currentYear = new Date().getUTCFullYear();

  // Same composition contract as <ListenerArchetypeChips> — bare
  // `<li>` elements share the parent `<ul>` so both surfaces wrap
  // as one continuous chip row. Each chip carries an
  // `<IconTooltip>` with a rich hover-state explanation of the
  // underlying number, matching the archetype chips' treatment.
  return (
    <>
      {milestones.map((m) => {
        const params = {
          count: m.value,
          compact: format.number(m.value, { notation: "compact" }),
          full: format.number(m.value),
          year: String(m.value),
          years: currentYear - m.value,
        };
        const label = t(`${m.id}.label`, params);
        const why = t(`${m.id}.why`, params);
        return (
        <li key={m.id} className="inline-flex">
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
            className="border-border/60 bg-card/40 text-foreground/90 h-6 items-center rounded-full border px-2.5 text-[11px] font-medium"
          >
            {label}
          </IconTooltip>
        </li>
        );
      })}
    </>
  );
}
