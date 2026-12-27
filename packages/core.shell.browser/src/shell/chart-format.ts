// How a chart writes its numbers, dates and names, in the page's language, and colours its series.

import type { ChartData } from "@statewalker/core.sdk/a2ui";

/** A series' colour (styles.css), the same however many there are. */
export const colorOf = (series: number): string => `var(--chart-${series + 1})`;

const DAY = 86_400_000;

/** How the values of a chart are written, in the page's language. */
export function formats({ type, xs, values }: ChartData, locale: string) {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
  const all = values.flat().filter((v) => v !== undefined);
  const most = Math.max(...all.map(Math.abs));
  const axis =
    most >= 10_000
      ? new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 })
      : number;
  const date = (options: Intl.DateTimeFormatOptions) => {
    const format = new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options });
    return (v: number | string) => format.format(Number(v));
  };
  let along = (v: number | string) => String(v);
  let tick = along;
  if (type === "number") {
    // years are no quantity: "2027", not "2,027"
    const years = xs.every((v) => Number.isInteger(v) && Number(v) > 999 && Number(v) < 3000);
    along = tick = years ? String : (v) => number.format(Number(v));
  } else if (type === "date") {
    const at = xs.map(Number);
    const span = Math.max(...at) - Math.min(...at);
    const days = at.every((v) => v % DAY === 0);
    const months = days && at.every((v) => new Date(v).getUTCDate() === 1);
    along = months
      ? date({ month: "long", year: "numeric" })
      : days
        ? date({ dateStyle: "medium" })
        : date({ dateStyle: "medium", timeStyle: "short" });
    tick =
      span > 1500 * DAY
        ? date({ year: "numeric" })
        : span > 300 * DAY
          ? date({ month: "short", year: "2-digit" })
          : months
            ? date({ month: "short" })
            : span > 2 * DAY || days
              ? date({ day: "numeric", month: "short" })
              : date({ hour: "2-digit", minute: "2-digit" });
  }
  return {
    value: (v: number) => number.format(v),
    axis: (v: number) => axis.format(v),
    along,
    tick,
  };
}
