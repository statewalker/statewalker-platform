// A field told to the model, and its answer checked: the type, the options, the limits, and that the
// document holds the words given for it.

import type { JsonSchema } from "@statewalker/core.sdk";
import { numbersIn, plain } from "@statewalker/fragment.sites/checked";
import type { Field, Tables, Value } from "./api.js";
import { DIGITS, PRECISION } from "./definition.js";

/** A value with the words behind it. */
export interface Found {
  value: Value;
  quote: string;
}
/** What was taken of an answer, and what was wrong with the rest. */
export interface Checked {
  found: Found[];
  wrong?: string;
  /** Words of the document that came with what is wrong. */
  near?: string;
}

// ---- told to the model ---------------------------------------------------------------------------

const QUOTE: JsonSchema = { type: ["string", "null"] };

function valueSchema(field: Field): JsonSchema {
  switch (field.type) {
    case "integer":
      return { type: ["integer", "null"] };
    case "boolean":
      return { type: ["boolean", "null"] };
    case "choice":
      return { type: ["string", "null"], enum: [...(field.options ?? []), null] };
    default:
      return { type: ["string", "null"] };
  }
}

const closed = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

/** The answer for one field: the words first, so that the value is made from them. */
export function answerSchema(field: Field): JsonSchema {
  const one = closed({ quote: QUOTE, value: valueSchema(field) });
  return field.list ? { type: "array", items: one } : one;
}

/** The answer for a document: each table with its fields, or with its rows. */
export const tablesSchema = (tables: Tables): JsonSchema =>
  closed(
    Object.fromEntries(
      Object.entries(tables).map(([name, { each, fields }]) => {
        const row = closed(Object.fromEntries(fields.map((f) => [f.name, answerSchema(f)])));
        return [name, each === undefined ? row : { type: "array", items: row }];
      }),
    ),
  );

/** A field in words: what its value looks like, and what is expected. */
export function told(field: Field): string {
  const { type, unit, minimum, maximum, digits = DIGITS } = field;
  const looks = {
    text: "text",
    integer: "a whole number",
    decimal: `a number as text, its digits with a point and nothing else, as "1234.5"; at most ${digits} digits after the point`,
    boolean: "true or false",
    date: "a date as YYYY-MM-DD",
    datetime: "a date and time as YYYY-MM-DDTHH:MM:SS, as the document tells it, with no time zone",
    choice: `one of ${JSON.stringify(field.options ?? [])}`,
  }[type];
  const more = [
    ...(unit ? [`in ${unit}`] : []),
    ...(minimum === undefined ? [] : [`${minimum} at least`]),
    ...(maximum === undefined ? [] : [`${maximum} at most`]),
    ...(field.example ? [`for example ${JSON.stringify(field.example)}`] : []),
    ...(field.list ? ["a list: one entry for each, empty when there are none"] : []),
  ];
  const expected = field.description ? `: ${field.description}` : "";
  return `${field.name} (${[looks, ...more].join("; ")})${expected}`;
}

// ---- checked ---------------------------------------------------------------------------------------

/** Whether a document holds some words. */
export type Holds = (quote: string) => boolean;
export function holder(text: string): Holds {
  const whole = plain(text);
  return (quote) => {
    const words = plain(quote);
    return words.length > 0 && whole.includes(words);
  };
}

/** What can be taken of `answer` for `field`. An empty one is right: the document does not say it. */
export function checked(field: Field, answer: unknown, holds: Holds): Checked {
  if (!field.list) return checkedOne(field, answer, holds);
  if (answer === undefined || answer === null) return { found: [] };
  const all = (Array.isArray(answer) ? answer : [answer]).map((x) => checkedOne(field, x, holds));
  const wrong = all.flatMap((c) => c.wrong ?? []);
  const found = distinct(all.flatMap((c) => c.found));
  const near = all.filter((c) => c.wrong).map((c) => c.near);
  return {
    found,
    ...(wrong.length ? { wrong: wrong.join(" ") } : {}),
    // one place is shown again: with several, the whole part is
    ...(near.length === 1 && near[0] ? { near: near[0] } : {}),
  };
}

/** Each value once, as it came first. */
function distinct(found: readonly Found[]): Found[] {
  const first = new Map<string, Found>();
  for (const f of found) if (!first.has(sameKey(f.value))) first.set(sameKey(f.value), f);
  return [...first.values()];
}

/** Values that are equal have one key: letters, spaces and marks are no difference. */
export const sameKey = (value: Value) =>
  typeof value === "string" ? plain(value) || value : String(value);

function checkedOne(field: Field, answer: unknown, holds: Holds): Checked {
  const given = (
    typeof answer === "object" && answer !== null ? answer : { value: answer }
  ) as Partial<Record<"value" | "quote", unknown>>;
  const raw = typeof given.value === "string" ? given.value.trim() : given.value;
  if (raw === undefined || raw === null || raw === "") return { found: [] };
  const quote = typeof given.quote === "string" ? given.quote.trim() : "";
  const shown = JSON.stringify(raw)?.slice(0, 200);
  const read = typed(field, raw);
  const near = quote && holds(quote) ? { near: quote } : {};
  if ("wrong" in read) return { found: [], wrong: `${shown} ${read.wrong}.`, ...near };
  // a "no" that rests on no words: the document does not speak of it
  if (read.value === false && !quote) return { found: [] };
  if (!quote) return { found: [], wrong: `${shown} came with no words of the document.` };
  if (!("near" in near))
    return {
      found: [],
      wrong: `The document does not hold the words ${JSON.stringify(quote.slice(0, 300))} given for ${shown}.`,
    };
  if (typeof read.value === "number" || field.type === "decimal")
    if (!saysNumber(quote, Number(read.value)))
      return {
        found: [],
        wrong: `${shown} does not stand in the words given for it, ${JSON.stringify(quote.slice(0, 300))}.`,
        ...near,
      };
  return { found: [{ value: read.value, quote }] };
}

/** Whether the digits of `quote` can mean `value`: as they are, or as thousands and more ("1.5
 * million"). A quote without digits may tell the number in words, which code can't read. */
function saysNumber(quote: string, value: number): boolean {
  if (!/[0-9]/.test(quote)) return true;
  const size = Math.abs(value);
  const near = (n: number) => Math.abs(n - size) <= Math.max(1e-9, size * 1e-9);
  for (const text of numbersIn(quote)) {
    const n = Number(text);
    if (near(n)) return true;
    for (let power = 3; n && power <= 12; power++) if (near(n * 10 ** power)) return true;
  }
  return false;
}

function typed(field: Field, raw: unknown): { value: Value } | { wrong: string } {
  switch (field.type) {
    case "text":
      return typeof raw === "object" ? { wrong: "is no text" } : { value: String(raw) };
    case "boolean": {
      const yes = typeof raw === "string" ? raw.toLowerCase() : raw;
      if (yes === true || yes === "true") return { value: true };
      if (yes === false || yes === "false") return { value: false };
      return { wrong: "is neither true nor false" };
    }
    case "choice": {
      const options = field.options ?? [];
      const own =
        options.find((o) => o === raw) ?? options.find((o) => plain(o) === plain(`${raw}`));
      return own === undefined
        ? { wrong: `is none of ${JSON.stringify(options)}` }
        : { value: own };
    }
    case "integer": {
      const n = typeof raw === "string" && /^[-+]?\d+$/.test(raw) ? Number(raw) : raw;
      if (typeof n !== "number" || !Number.isSafeInteger(n)) return { wrong: "is no whole number" };
      return limited(field, n) ?? { value: n };
    }
    case "decimal":
      return decimalOf(field, raw);
    case "date": {
      const day = typeof raw === "string" ? /^(\d{4}-\d\d-\d\d)$/.exec(raw)?.[1] : undefined;
      return day && isDay(day) ? { value: day } : { wrong: "is no date as YYYY-MM-DD" };
    }
    case "datetime": {
      // the zone is left out: what is kept is the time the document tells
      const [, day = "", time = "00:00:00"] =
        /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d(?::\d\d(?:\.\d+)?)?)(?:Z|[-+]\d\d:?\d\d)?)?$/.exec(
          String(raw),
        ) ?? [];
      const [hours = 0, minutes = 0, seconds = 0] = time.split(":").map(Number);
      return isDay(day) && hours < 24 && minutes < 60 && seconds < 60
        ? { value: `${day}T${time.length === 5 ? `${time}:00` : time}` }
        : { wrong: "is no date and time as YYYY-MM-DDTHH:MM:SS" };
    }
  }
}

/** Whether there is such a day: no 30th of February. */
function isDay(day: string): boolean {
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
}

function decimalOf(field: Field, raw: unknown): { value: Value } | { wrong: string } {
  const { digits = DIGITS } = field;
  const [, sign = "", whole, after = ""] = /^([-+]?)(\d+)(?:\.(\d+))?$/.exec(String(raw)) ?? [];
  if (whole === undefined)
    return { wrong: "is no number of digits with a point, without spaces, commas or a currency" };
  const part = after.replace(/0+$/, "");
  if (part.length > digits)
    return { wrong: `has more than ${digits} digits after the point, and the field keeps no more` };
  const units = whole.replace(/^0+(?=\d)/, "");
  if (units.length > PRECISION - digits) return { wrong: "has more digits than the column holds" };
  const value = `${sign === "-" && /[1-9]/.test(units + part) ? "-" : ""}${units}${digits ? `.${part.padEnd(digits, "0")}` : ""}`;
  return limited(field, Number(value)) ?? { value };
}

function limited({ minimum, maximum }: Field, n: number): { wrong: string } | undefined {
  if (minimum !== undefined && n < minimum) return { wrong: `is below ${minimum}, the least` };
  if (maximum !== undefined && n > maximum) return { wrong: `is above ${maximum}, the most` };
  return undefined;
}
