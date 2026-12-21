import { getListenerMilestones, STREAK_CHIP_MIN, type MilestoneId } from "@/lib/listener-milestones";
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
  streakDays,
}: {
  name: string;
  /** Milestones shown elsewhere on the page. */
  omit?: MilestoneId[];
  /**
   * Current streak from the local history (same rule as the Records card).
   * When given it replaces ListenBrainz's month-of-activity guess, so the
   * chip and the card never disagree.
   */
  streakDays?: number;
}) {
  let milestones = (await getListenerMilestones(name)).filter((m) => !omit.includes(m.id));
  if (streakDays !== undefined) {
    milestones = milestones.filter((m) => m.id !== "streak");
    if (streakDays >= STREAK_CHIP_MIN && !omit.includes("streak")) {
      const at = milestones.findIndex((m) => m.id === "listeningSince");
      const chip = { id: "streak" as const, value: streakDays };
      if (at < 0) milestones.push(chip);
      else milestones.splice(at, 0, chip);
    }
  }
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
                <span className="text-background/70 mt-0.5 block text-xs leading-4">
                  {why}
                </span>
              </span>
            }
            className="border-border/60 bg-card/40 text-foreground/90 h-6 items-center rounded-full border px-2.5 text-xs font-medium"
          >
            {label}
          </IconTooltip>
        </li>
        );
      })}
    </>
  );
}
