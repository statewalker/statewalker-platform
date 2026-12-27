// Where a chart's axes are labelled: round numbers, and the first days, months and years there are
// room for, so that no two labels read the same.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The round step ("1", "2" or "5" and zeros) that parts `span` in at most `most`. */
function roundStep(span: number, most: number): number {
  const least = span / Math.max(1, most);
  const power = 10 ** Math.floor(Math.log10(least));
  const by = [1, 2, 5, 10].find((n) => n * power >= least * (1 - 1e-9)) ?? 10;
  return by * power;
}

/** The multiples of `step` from `from` to `to`, without what adding fractions leaves. */
function multiples(from: number, to: number, step: number): number[] {
  const first = Math.ceil(from / step - 1e-9);
  const last = Math.floor(to / step + 1e-9);
  return Array.from({ length: last - first + 1 }, (_, i) =>
    Number(((first + i) * step).toPrecision(12)),
  );
}

/** The round numbers between two; whole ones when the chart holds no others. */
export function numberTicks(from: number, to: number, most: number, whole = false): number[] {
  if (from === to) return [from];
  const step = roundStep(to - from, most);
  return multiples(from, to, whole ? Math.max(1, step) : step);
}

/** An axis around `least` and `most` that begins and ends at a round number. */
export function roundedAxis(least: number, most: number, count: number) {
  // one value alone has some room around it
  const room = least === most ? Math.abs(least) / 2 || 1 : 0;
  const [from, to] = [least - room, most + room];
  const step = roundStep(to - from, count);
  const ends = [Math.floor(from / step + 1e-9), Math.ceil(to / step - 1e-9)] as const;
  const ticks = multiples(ends[0] * step, ends[1] * step, step);
  return { domain: [ticks[0] as number, ticks.at(-1) as number] as const, ticks };
}

export type DateUnit = "time" | "day" | "month" | "year";

/** The dates (ms, UTC) between two that are the first of a unit, at most about `most` of them; with
 * `least`, the shortest unit of the data. */
export function dateTicks(
  from: number,
  to: number,
  most: number,
  least: DateUnit = "time",
): { ticks: number[]; unit: DateUnit } {
  if (from === to) return { ticks: [from], unit: least };
  const span = to - from;
  const fits = (length: number) => span / length <= most;
  if (least === "time") {
    const step = [1, 5, 15, 30, 60, 180, 360, 720].map((n) => n * MINUTE).find(fits);
    if (step) return { ticks: multiples(from, to, step), unit: "time" };
  }
  const date = (at: number) => new Date(at);
  const [first, last] = [date(from), date(to)];
  const between = (ticks: number[]) => ticks.filter((at) => at >= from && at <= to);
  if (least === "time" || least === "day") {
    // counted from the first day: weeks and halves of months fit no calendar
    const days = [1, 2, 7, 14].find((n) => fits(n * DAY));
    if (days) {
      const start = Math.ceil(from / DAY) * DAY;
      const count = Math.floor((to - start) / (days * DAY)) + 1;
      return {
        ticks: Array.from({ length: count }, (_, i) => start + i * days * DAY),
        unit: "day",
      };
    }
  }
  const years = last.getUTCFullYear() - first.getUTCFullYear();
  if (least !== "year") {
    const months = [1, 3, 6].find((n) => fits(n * 30 * DAY));
    if (months) {
      const all = Array.from({ length: Math.ceil(((years + 1) * 12) / months) }, (_, i) =>
        Date.UTC(first.getUTCFullYear(), i * months),
      );
      const ticks = between(all);
      if (ticks.length) return { ticks, unit: "month" };
    }
  }
  const step = Math.max(1, roundStep(Math.max(1, years), most));
  const at = multiples(first.getUTCFullYear(), last.getUTCFullYear(), step);
  return { ticks: between(at.map((year) => date(0).setUTCFullYear(year, 0, 1))), unit: "year" };
}
