// What of an answer is taken: types, options, limits, and the words behind a value.

import { expect, test } from "vitest";
import type { Field } from "../src/api.js";
import { around, partsOf, tokensOf } from "../src/parts.js";
import { checked, holder, tablesSchema, told } from "../src/values.js";
import { say } from "./model.js";

const TEXT =
  "Invoice 7 of **Acme  Ltd**, issued on 3 March 2026. Total: 1,234.50 EUR for 12 chairs.\n" +
  "Turnover was 1.5 million; the term is thirty days. Refund: (20.00). Shipped 2026-03-04 at 09:30.";
const holds = holder(TEXT);
/** The value taken, or why none is. */
function take(field: Partial<Field>, value: unknown, quote: string | null = "Invoice 7") {
  const { found, wrong } = checked({ name: "x", type: "text", ...field }, say(value, quote), holds);
  return wrong ?? found[0]?.value ?? null;
}

test("text, a choice and a yes or no", () => {
  // marks of Markdown and spaces are no difference
  expect(take({}, "Acme Ltd", "of Acme Ltd")).toBe("Acme Ltd");
  const choice: Partial<Field> = { type: "choice", options: ["EUR", "USD"] };
  expect(take(choice, "eur", "1,234.50 EUR")).toBe("EUR");
  expect(take(choice, "CHF", "1,234.50 EUR")).toBe('"CHF" is none of ["EUR","USD"].');
  expect(take({ type: "boolean" }, true)).toBe(true);
  expect(take({ type: "boolean" }, "yes")).toMatch(/neither true nor false/);
});

test("numbers: their type, their limits, and that they stand in their words", () => {
  const total = "Total: 1,234.50 EUR";
  expect(take({ type: "decimal" }, "1234.5", total)).toBe("1234.50");
  expect(take({ type: "decimal" }, 1234.5, total)).toBe("1234.50");
  expect(take({ type: "decimal", digits: 0 }, "1234.5", total)).toMatch(/more than 0 digits/);
  expect(take({ type: "decimal" }, "1,234.50", total)).toMatch(/is no number of digits/);
  expect(take({ type: "decimal" }, "12345678901234567890", total)).toMatch(/more digits than/);
  expect(take({ type: "decimal" }, "-20", "Refund: (20.00)")).toBe("-20.00");
  expect(take({ type: "integer" }, 12, "for 12 chairs")).toBe(12);
  expect(take({ type: "integer" }, 1.5, "1.5 million")).toMatch(/is no whole number/);
  expect(take({ type: "integer" }, 1_500_000, "1.5 million")).toBe(1_500_000);
  // in words: code can't read it, and doesn't refuse it
  expect(take({ type: "integer" }, 30, "thirty days")).toBe(30);
  expect(take({ type: "integer" }, 13, "for 12 chairs")).toMatch(/does not stand in the words/);
  expect(take({ type: "integer", maximum: 10 }, 12, "for 12 chairs")).toMatch(/is above 10/);
  expect(take({ type: "integer", minimum: 20 }, 12, "for 12 chairs")).toMatch(/is below 20/);
});

test("dates and times are days that exist, without a zone", () => {
  expect(take({ type: "date" }, "2026-03-03", "3 March 2026")).toBe("2026-03-03");
  expect(take({ type: "date" }, "2026-02-30")).toMatch(/is no date/);
  expect(take({ type: "date" }, "3 March 2026")).toMatch(/is no date/);
  const time = { type: "datetime" } as const;
  expect(take(time, "2026-03-04T09:30")).toBe("2026-03-04T09:30:00");
  expect(take(time, "2026-03-04T09:30:00+02:00")).toBe("2026-03-04T09:30:00");
  expect(take(time, "2026-03-04")).toBe("2026-03-04T00:00:00");
  expect(take(time, "2026-03-04T25:00:00")).toMatch(/is no date and time/);
});

test("nothing is nothing, and a value needs words that the document holds", () => {
  for (const empty of [null, undefined, "", "  "]) expect(take({}, empty, null)).toBe(null);
  // a "no" without words: the document does not speak of it
  expect(take({ type: "boolean" }, false, null)).toBe(null);
  expect(take({ type: "boolean" }, true, null)).toMatch(/came with no words/);
  expect(take({}, "Not found", null)).toMatch(/came with no words/);
  expect(take({}, "Acme", "sold by Acme")).toMatch(/does not hold the words "sold by Acme"/);
});

test("a list keeps what is right, each value once", () => {
  const field: Field = { name: "x", type: "integer", list: true };
  const list = [say(12, "for 12 chairs"), say(7, "Invoice 7"), say("12", "12 chairs"), say("many")];
  const { found, wrong } = checked(field, list, holds);
  expect(found).toEqual([
    { value: 12, quote: "for 12 chairs" },
    { value: 7, quote: "Invoice 7" },
  ]);
  expect(wrong).toBe('"many" is no whole number.');
  expect(checked(field, null, holds)).toEqual({ found: [] });
});

test("the model is told the types as JSON Schema and in words", () => {
  const schema = tablesSchema({
    invoice: {
      fields: [
        { name: "total", type: "decimal" },
        { name: "currency", type: "choice", options: ["EUR"] },
      ],
    },
    lines: { each: "a line", fields: [{ name: "count", type: "integer", list: true }] },
  });
  expect(schema).toMatchObject({
    required: ["invoice", "lines"],
    additionalProperties: false,
    properties: {
      invoice: {
        type: "object",
        properties: {
          total: { properties: { value: { type: ["string", "null"] } } },
          currency: { properties: { value: { enum: ["EUR", null] } } },
        },
      },
      lines: {
        type: "array",
        items: {
          properties: {
            count: {
              type: "array",
              items: { properties: { value: { type: ["integer", "null"] } } },
            },
          },
        },
      },
    },
  });
  const said = told({
    name: "total",
    type: "decimal",
    unit: "EUR",
    minimum: 0,
    description: "Tax included",
    example: "12.00",
  });
  for (const part of ["total", "in EUR", "0 at least", '"12.00"', "Tax included"])
    expect(said).toContain(part);
});

test("a long text is cut between its paragraphs, and each part knows what stands before", () => {
  const paragraphs = Array.from({ length: 300 }, (_, i) => `${i} ${"word ".repeat(60)}`);
  const text = paragraphs.join("\n\n");
  expect(partsOf("short")).toEqual([{ text: "short", number: 1, of: 1 }]);
  const parts = partsOf(text);
  expect(parts.length).toBe(Math.ceil(tokensOf(text) / 10_000));
  expect(parts.map((p) => p.text).join("")).toBe(text);
  for (const [i, part] of parts.entries()) {
    expect(tokensOf(part.text)).toBeLessThan(10_200);
    expect(part.text).toMatch(/^\d+ word/);
    if (i) expect(parts[i - 1]?.text.endsWith(part.before as string)).toBe(true);
    if (i) expect(text.startsWith(part.head as string)).toBe(true);
  }
  // other scripts have fewer letters to a token
  expect(tokensOf("слово".repeat(8))).toBe(20);
  expect(tokensOf("漢字".repeat(8))).toBe(16);
  // a text without any place to cut
  expect(
    partsOf("😀".repeat(15_000))
      .map((p) => p.text)
      .join(""),
  ).toBe("😀".repeat(15_000));
});

test("words are shown with what is around them, as they are written there", () => {
  expect(around(TEXT, "invoice 7 of acme ltd")).toContain("**Acme  Ltd**, issued");
  expect(around(TEXT, "nowhere at all")).toBeUndefined();
});
