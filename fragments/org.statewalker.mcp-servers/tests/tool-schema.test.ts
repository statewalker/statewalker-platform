// What is kept of the tools a server lists: known keywords, within limits, local references
// written in their place.

import { expect, test } from "vitest";
import { MAX_TOOLS } from "../src/api.js";
import { cleanSchema, line, slug, toolsOf } from "../src/tool-schema.js";

test("a schema keeps what describes values, not patterns nor what is unknown", () => {
  expect(
    cleanSchema({
      type: "object",
      $schema: "https://json-schema.org/draft/2020-12/schema",
      properties: {
        q: { type: "string", pattern: "(a+)+$", format: "email", description: "Words\u0007\nhere" },
        n: { type: ["integer", "null"], minimum: 1, default: 3 },
        of: { anyOf: [{ const: "a" }, { enum: ["b", "c"] }] },
      },
      required: ["q", 3],
      additionalProperties: false,
      patternProperties: { ".*": {} },
    }),
  ).toEqual({
    type: "object",
    properties: {
      q: { type: "string", description: "Words here" },
      n: { type: ["integer", "null"], minimum: 1, default: 3 },
      of: { anyOf: [{ const: "a" }, { enum: ["b", "c"] }] },
    },
    required: ["q"],
    additionalProperties: false,
  });
  expect(cleanSchema(undefined)).toEqual({ type: "object" });
});

test("nothing that a model's provider refuses, which would end every turn", () => {
  const properties = { id: { type: "string" }, list: { type: "array", items: [{}, {}] } };
  const either = [{ required: ["id"] }, { required: ["list"] }];
  expect(cleanSchema({ type: "object", properties, oneOf: either, enum: [{}] })).toEqual({
    type: "object",
    properties: { id: { type: "string" }, list: { type: "array", items: {} } },
  });
  expect(
    cleanSchema({
      type: "object",
      description: "A query.",
      properties: { $filter: { type: "string" }, top: { type: "integer" } },
      required: ["$filter"],
      additionalProperties: false,
    }),
  ).toEqual({
    type: "object",
    description: "A query. Properties: $filter, top",
    additionalProperties: true,
  });
});

test("references: a local one in its place, one to itself or to elsewhere any value", () => {
  const cleaned = cleanSchema({
    type: "object",
    properties: {
      at: { $ref: "#/$defs/Place", description: "Where" },
      tree: { $ref: "#/$defs/Tree" },
      far: { $ref: "https://example.org/schema" },
    },
    $defs: {
      Place: { type: "string", maxLength: 5 },
      Tree: { type: "object", properties: { child: { $ref: "#/$defs/Tree" } } },
    },
  });
  expect(cleaned.properties).toEqual({
    at: { type: "string", maxLength: 5, description: "Where" },
    tree: { type: "object", properties: { child: {} } },
    far: {},
  });
});

test("a schema that grows without end is any object", () => {
  const $defs = Object.fromEntries(
    Array.from({ length: 11 }, (_, i) => [
      `d${i}`,
      { allOf: Array(8).fill({ $ref: `#/$defs/d${i + 1}` }) },
    ]),
  );
  const properties = { a: { $ref: "#/$defs/d0" } };
  expect(cleanSchema({ type: "object", properties, $defs })).toEqual({ type: "object" });
});

test("tools: one key each, an unmarked one writes, the first ones only", () => {
  const { tools, left } = toolsOf(
    [
      { name: "getPage", annotations: { readOnlyHint: true } },
      { name: "get_page" },
      { name: "日本" },
      ...Array.from({ length: MAX_TOOLS }, (_, i) => ({ name: `t${i}` })),
    ],
    "Wiki",
  );
  expect(tools.slice(0, 3).map((t) => [t.key, t.reads])).toEqual([
    ["get-page", true],
    ["get-page-2", false],
    ["tool", false],
  ]);
  expect([tools.length, left]).toEqual([MAX_TOOLS, 3]);
});

test("a slug and a line", () => {
  expect(slug("Read_Wiki.Page  2")).toBe("read-wiki-page-2");
  expect(line(" a\u202e\n b ", 10)).toBe("a b");
  expect(line("abcdef", 4)).toBe("abc…");
});
