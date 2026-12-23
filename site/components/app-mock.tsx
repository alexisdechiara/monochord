import { getTranslations } from "next-intl/server";
import { Bars } from "./bars";
import { Cover } from "./cover";
import { MonochordMark } from "./wordmark-mark";

/*
 * The top of a real overview page, drawn in HTML so the hero stays sharp
 * at every size, in both colour schemes and in the colour being tried.
 * The numbers are invented.
 */

const WEEKS = 52;
const WEEKS_ON_PHONE = 20;

/** Deterministic "listening" level 0-4 for a calendar cell. */
function level(i: number): number {
  const x = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
  const r = x - Math.floor(x);
  // Quieter in the middle, as a summer away would be.
  const week = Math.floor(i / 7);
  const v = r + (i % 7 >= 5 ? 0.12 : 0) - (week > 20 && week < 34 ? 0.35 : 0);
  if (v < 0.12) return 0;
  if (v < 0.42) return 1;
  if (v < 0.7) return 2;
  if (v < 0.9) return 3;
  return 4;
}

const LEVEL_CLASS = ["bg-muted", "bg-primary/20", "bg-primary/45", "bg-primary/70", "bg-primary"];

export async function AppMock() {
  const t = await getTranslations("Mock");
  return (
    <div className="border-border bg-background overflow-hidden rounded-2xl border shadow-[0_24px_60px_-20px_rgb(0_0_0/0.25)]">
      <div className="border-border flex items-center justify-between gap-3 border-b px-4 py-3 sm:px-5">
        <MonochordMark className="h-4" />
        <span className="text-muted-foreground text-xs">music.example.com</span>
      </div>
      <div className="grid gap-3 p-3 sm:grid-cols-3 sm:gap-4 sm:p-5">
        <div className="bg-deep flex items-end gap-4 rounded-xl p-4 text-white sm:col-span-2 sm:gap-5">
          <Cover kind="waves" className="size-24 sm:size-36" />
          <div className="min-w-0">
            <p className="text-xs sm:text-sm">{t("playing")}</p>
            <p className="mt-1 text-2xl leading-tight font-semibold tracking-tight sm:text-4xl">Let It Happen</p>
            <p className="mt-1 text-sm">Tame Impala · Currents</p>
          </div>
        </div>
        <div className="border-border flex flex-col justify-between gap-4 rounded-xl border p-4">
          <div>
            <p className="text-muted-foreground text-sm">{t("week")}</p>
            <p className="text-3xl font-semibold tracking-tight tabular-nums">128</p>
          </div>
          <Bars values={[45, 71, 29, 100, 59, 84, 25]} className="h-14" />
        </div>
        <div className="border-border rounded-xl border p-4 sm:col-span-3">
          <div className="grid auto-cols-fr grid-flow-col grid-rows-7 gap-[3px]">
            {Array.from({ length: WEEKS * 7 }, (_, i) => (
              <span
                key={i}
                className={`aspect-square rounded-[3px] ${LEVEL_CLASS[level(i)]} ${
                  i < (WEEKS - WEEKS_ON_PHONE) * 7 ? "hidden sm:block" : ""
                }`}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
