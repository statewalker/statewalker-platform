// The definition's file: what is taken, where what is not stands, and a JSON Schema as fields.

import type { JsonSchema } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import type { Field } from "../src/api.js";
import { columnOf, lineOf, readDefinition, tablesOf } from "../src/definition.js";
import { columnsOf } from "../src/new.js";

const INVOICES = {
  title: "Supplier invoices",
  files: ["house/invoices/**/*.pdf", "!house/invoices/drafts"],
  about: "Amounts without a currency are in euros.",
  tables: {
    invoices: {
      fields: [
        { name: "supplier", type: "text", required: true, description: "Who issued it" },
        { name: "issued", type: "date" },
        { name: "total", type: "decimal", unit: "EUR", minimum: 0 },
        { name: "currency", type: "choice", options: ["EUR", "USD"] },
        { name: "paid", type: "boolean" },
      ],
    },
    lines: {
      each: "one line of the table of goods",
      fields: [{ name: "item", type: "text" }],
    },
  },
};
// biome-ignore lint/suspicious/noExplicitAny: a definition made wrong on purpose
type Loose = any;
/** The problems of the definition once `change` was made to it. */
function problems(change: (d: Loose) => void) {
  const d = structuredClone(INVOICES);
  change(d);
  return readDefinition(JSON.stringify(d)).problems?.map((p) => `${p.at}: ${p.message}`);
}

test("a definition is read as it is written", () => {
  expect(readDefinition(JSON.stringify(INVOICES))).toEqual({ definition: INVOICES });
});

test("what is wrong is told with its place", () => {
  expect(readDefinition("{ files: 1 }").problems?.[0]?.message).toMatch(/^is no JSON: /);
  const at = (change: (d: Loose) => void) => problems(change)?.map((p) => p.split(":")[0]);
  const fields = "/tables/invoices/fields";
  expect(at((d) => (d.tables.invoices.fields[1].type = "day"))).toEqual([`${fields}/1/type`]);
  expect(at((d) => delete d.tables.invoices.fields[1].type)?.[0]).toContain(`${fields}/1`);
  // a key that is misspelled is not passed over
  expect(problems((d) => (d.tables.invoices.fields[1].desription = "x"))?.[0]).toMatch(
    /fields\/1.*desription/,
  );
  expect(at((d) => (d.files = []))).toEqual(["/files"]);
  expect(at((d) => (d.tables = {}))).toEqual(["/tables"]);
  // the files by the collections' rules
  expect(at((d) => d.files.push("../other"))).toEqual(["/files/2"]);
  expect(at((d) => (d.larger = "yes"))).toEqual(["/larger"]);
});

test("a person reads what is wrong in their words, at a place with its name", () => {
  const lines = (text: string) => {
    const read = readDefinition(text);
    return read.problems?.map((p) => lineOf(p, read.given));
  };
  const changed = (change: (d: Loose) => void) => {
    const d = structuredClone(INVOICES) as Loose;
    change(d);
    return lines(JSON.stringify(d));
  };
  expect(lines(" ")).toEqual([
    "The file is empty: Help, Tables from files, has an example to copy",
  ]);
  expect(lines("{}")).toEqual(['"files" is missing', '"tables" is missing']);
  expect(changed((d) => (d.tables.invoices.fields[1].type = "number"))).toEqual([
    'tables › invoices › fields › "issued" › type: has to be one of "text", "integer", "decimal", "boolean", "date", "datetime", "choice"',
  ]);
  expect(changed((d) => (d.tables.lines.fields = { item: "text" }))).toEqual([
    "tables › lines › fields: is a group in { }, and has to be a list in [ ]",
  ]);
  expect(changed((d) => d.files.push("../x"))).toEqual([
    'files › "../x": is no path of a project: <project>/<path>',
  ]);
});

test("what is named becomes columns", () => {
  expect(columnsOf("Who makes it, Gesamtpreis (€), été; цена, цена").map((f) => f.name)).toEqual([
    "who_makes_it",
    "gesamtpreis",
    "ete",
    "column_4",
    "column_5",
  ]);
});

test("names are columns of SQL, once each", () => {
  const named = (name: string) =>
    problems((d) => (d.tables.invoices.fields[1].name = name))?.join("\n");
  for (const name of ["_file", "total sum", "été", "1st", "a-b"])
    expect(named(name)).toMatch(/^\/tables\/invoices\/fields\/1\/name: .*is no name/);
  // SQL tells no small letters from capital ones
  expect(named("Supplier")).toBe('/tables/invoices/fields/1/name: "Supplier" is there twice');
  expect(problems((d) => (d.tables._files = d.tables.lines))?.[0]).toMatch(/^\/tables\/_files: /);
});

test("what belongs to one type is refused on another", () => {
  const wrong = (field: Partial<Field>) =>
    problems((d) => Object.assign(d.tables.lines.fields[0], field))?.[0]?.replace(
      "/tables/lines/fields/0",
      "",
    );
  expect(wrong({ type: "choice" })).toBe(": a choice needs its options");
  expect(wrong({ options: ["a"] })).toBe("/options: is only for a choice");
  expect(wrong({ minimum: 1 })).toBe("/minimum: is only for an integer or a decimal");
  expect(wrong({ type: "integer", digits: 2 })).toBe("/digits: is only for a decimal");
  expect(wrong({ type: "integer", minimum: 2, maximum: 1 })).toBe("/minimum: is above the maximum");
  expect(wrong({ type: "boolean", list: true })).toBe("/list: a yes or no can't be a list");
});

test("each type has its column", () => {
  const column = (field: Partial<Field>) => columnOf({ name: "x", type: "text", ...field });
  expect(
    ["text", "integer", "decimal", "boolean", "date", "datetime", "choice"].map((type) =>
      column({ type } as Field),
    ),
  ).toEqual(["VARCHAR", "BIGINT", "DECIMAL(18, 2)", "BOOLEAN", "DATE", "TIMESTAMP", "VARCHAR"]);
  expect(column({ type: "decimal", digits: 4 })).toBe("DECIMAL(18, 4)");
  expect(column({ type: "date", list: true })).toBe("JSON");
});

test("a JSON Schema becomes tables and fields", () => {
  expect(
    tablesOf(
      {
        type: "object",
        required: ["supplier"],
        properties: {
          supplier: { type: "string", description: "Who issued it", examples: ["Acme"] },
          "issued-on": { type: ["string", "null"], format: "date" },
          total: { anyOf: [{ type: "number", minimum: 0, multipleOf: 0.001 }, { type: "null" }] },
          kind: { $ref: "#/$defs/Kind" },
          address: { type: "object", properties: { city: { type: "string" } } },
          tags: { type: "array", items: { type: "string" }, description: "Its subjects" },
          lines: {
            type: "array",
            description: "one line of the goods",
            items: { type: "object", properties: { count: { type: "integer", maximum: 9 } } },
          },
        },
        $defs: { Kind: { enum: ["bill", "credit", null] } },
      },
      "invoices",
    ),
  ).toEqual({
    tables: {
      invoices: {
        fields: [
          {
            name: "supplier",
            type: "text",
            description: "Who issued it",
            example: "Acme",
            required: true,
          },
          { name: "issued_on", type: "date" },
          { name: "total", type: "decimal", minimum: 0, digits: 3 },
          { name: "kind", type: "choice", options: ["bill", "credit"] },
          { name: "address_city", type: "text" },
          { name: "tags", type: "text", description: "Its subjects", list: true },
        ],
      },
      lines: {
        each: "one line of the goods",
        fields: [{ name: "count", type: "integer", maximum: 9 }],
      },
    },
  });
  expect(
    tablesOf({
      type: "array",
      items: { title: "a person", properties: { n: { type: "string" } } },
    }),
  ).toEqual({ tables: { rows: { each: "a person", fields: [{ name: "n", type: "text" }] } } });
});

test("what no field can say is refused with its place in the schema", () => {
  const at = (x: JsonSchema) =>
    tablesOf({ type: "object", properties: { x } }).problems?.map((p) => p.at);
  expect(at({ type: ["string", "integer"] })).toEqual(["/properties/x"]);
  expect(at({ $ref: "#/$defs/None" })).toEqual(["/properties/x"]);
  expect(at({ enum: [1, 2] })).toEqual(["/properties/x"]);
  expect(at({ type: "array", items: { type: "array" } })).toEqual(["/properties/x/items"]);
  expect(at({})).toEqual(["/properties/x"]);
  // a schema that holds itself ends
  const tree = { type: "object", properties: { child: { $ref: "#" } } } as const;
  expect(tablesOf(tree).problems?.at(-1)?.message).toBe("refers to itself");
  expect(tablesOf({ $ref: "#" }).problems?.[0]?.message).toBe("refers to itself");
});
