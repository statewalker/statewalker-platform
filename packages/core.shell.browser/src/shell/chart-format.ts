// How a chart writes its numbers, dates and names, in the page's language, and colours its series.

import type { ChartData } from "@statewalker/core.sdk/a2ui";
import type { DateUnit } from "./chart-ticks.js";

/** A series' colour (styles.css), the same however many there are. */
export const colorOf = (series: number): string => `var(--chart-${series + 1})`;

const DAY = 86_400_000;

/** How the values of a chart are written, in the page's language. */
export function formats({ type, xs, values }: ChartData, locale: string) {
  let most = 0;
  for (const v of values.flat()) most = Math.max(most, Math.abs(v ?? 0));
  // as many digits as numbers of this size need
  const small = most > 0 && most < 1 ? Math.ceil(-Math.log10(most)) : 0;
  const number = new Intl.NumberFormat(
    locale,
    small > 9
      ? { notation: "scientific", maximumFractionDigits: 3 }
      : { maximumFractionDigits: 6 + small },
  );
  const value = (v: number) => number.format(v);
  const date = (options: Intl.DateTimeFormatOptions) => {
    const format = new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options });
    return (v: number | string) => format.format(Number(v));
  };

  let along = (v: number | string) => String(v);
  /** The shortest unit of the dates. */
  let unit: DateUnit = "time";
  if (type === "number") {
    // years are no quantity: "2027", not "2,027"
    const years = xs.every((v) => Number.isInteger(v) && Number(v) > 999 && Number(v) < 3000);
    const own = new Intl.NumberFormat(locale, { maximumSignificantDigits: 12 });
    along = years ? String : (v) => own.format(Number(v));
  } else if (type === "date") {
    const days = xs.every((v) => Number(v) % DAY === 0);
    unit = !days ? "time" : xs.every((v) => new Date(v).getUTCDate() === 1) ? "month" : "day";
    along = date(
      unit === "month"
        ? { month: "long", year: "numeric" }
        : { dateStyle: "medium", ...(days ? {} : { timeStyle: "short" }) },
    );
  }
  return {
    value,
    along,
    unit,
    /** The labels of an axis of numbers: short ones ("12K") where they tell the ticks apart. */
    axis(ticks: readonly number[]): (v: number) => string {
      if (Math.max(...ticks.map(Math.abs)) < 10_000) return value;
      for (const maximumFractionDigits of [1, 2]) {
        const short = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits });
        const told = new Set(ticks.map((v) => short.format(v)));
        if (told.size === ticks.length) return (v) => short.format(v);
      }
      return value;
    },
    /** The labels of dates of a unit; the year too, where there is more than one. */
    dates(ticks: readonly number[], of: DateUnit): (v: number | string) => string {
      const parts = (get: (d: Date) => number) => new Set(ticks.map((v) => get(new Date(v)))).size;
      const year = parts((d) => d.getUTCFullYear()) > 1 ? ({ year: "numeric" } as const) : {};
      const day = { day: "numeric", month: "short" } as const;
      if (of === "year") return date({ year: "numeric" });
      if (of === "month") return date({ month: "short", ...year });
      if (of === "day") return date({ ...day, ...year });
      const time = { hour: "2-digit", minute: "2-digit" } as const;
      return date(parts((d) => Math.floor(d.getTime() / DAY)) > 1 ? { ...day, ...time } : time);
    },
  };
}
