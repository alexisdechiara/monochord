import { useFormatter } from "next-intl";

/**
 * A listen's hour (HH:MM) in a fixed time zone. The zone is explicit,
 * so the server and the browser print the same text.
 */
export function ListenClock({
  ts,
  timeZone,
  className,
}: {
  ts: number;
  timeZone: string;
  className?: string;
}) {
  const format = useFormatter();
  const date = new Date(ts * 1000);
  return (
    <time dateTime={date.toISOString()} className={className}>
      {format.dateTime(date, { hour: "2-digit", minute: "2-digit", timeZone })}
    </time>
  );
}
