// Human-friendly formatting. Field campaign times are always shown in UTC.

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const longDateFmt = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const clockFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC" });

const toDate = (d: Date | string) => (typeof d === "string" ? new Date(d) : d);

export const shortDate = (d: Date | string) => dateFmt.format(toDate(d));
export const longDate = (d: Date | string) => longDateFmt.format(toDate(d));
export const time = (d: Date | string) => timeFmt.format(toDate(d));
export const clock = (d: Date | string) => clockFmt.format(toDate(d));

export function duration(start: Date | string, end: Date | string): string {
  const minutes = Math.round((toDate(end).getTime() - toDate(start).getTime()) / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${m} min` : `${m} min`;
}

export function compact(n: number | undefined): string {
  if (n === undefined) return "—";
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}
