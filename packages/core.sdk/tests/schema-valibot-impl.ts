// @ts-nocheck: a measuring stand-in, its runtime behaviour is what the test compares
// The same schema API as src/schema.ts, implemented on Valibot (research 08): to compare the JSON
// Schema both give and to measure what a Valibot-based schema facade weighs. Not shipped.

import { toJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";

// biome-ignore lint/suspicious/noExplicitAny: any schema
type A = v.GenericSchema<any>;
type Ann = { description?: string };
const ann = (a?: Ann) => (a?.description ? [v.description(a.description)] : []);
// biome-ignore lint/suspicious/noExplicitAny: the pipe's actions
const pipe = (schema: A, actions: any[]): A =>
  actions.length ? (v.pipe as (...x: unknown[]) => A)(schema, ...actions) : schema;
type StringO = Ann & {
  minLength?: number;
  maxLength?: number;
  pattern?: RegExp;
  format?: "email" | "uuid";
};
type NumO = Ann & { minimum?: number; maximum?: number };

const stringActions = (o: StringO = {}) =>
  Object.entries(o).flatMap(([k, x]) =>
    k === "minLength"
      ? [v.minLength(x as number)]
      : k === "maxLength"
        ? [v.maxLength(x as number)]
        : k === "pattern"
          ? [v.regex(x as RegExp)]
          : k === "format"
            ? [x === "email" ? v.email() : v.uuid()]
            : [],
  );
const numActions = (o: NumO = {}) =>
  Object.entries(o).flatMap(([k, x]) =>
    k === "minimum" ? [v.minValue(x as number)] : k === "maximum" ? [v.maxValue(x as number)] : [],
  );

export const sv = {
  string: (o?: StringO) => pipe(v.string(), [...stringActions(o), ...ann(o)]),
  number: (o?: NumO) => pipe(v.number(), [...numActions(o), ...ann(o)]),
  integer: (o?: NumO) => pipe(v.number(), [v.integer(), ...numActions(o), ...ann(o)]),
  boolean: (a?: Ann) => pipe(v.boolean(), ann(a)),
  null: (a?: Ann) => pipe(v.null(), ann(a)),
  unknown: (a?: Ann) => pipe(v.unknown(), ann(a)),
  literal: (x: string | number | boolean, a?: Ann) => pipe(v.literal(x), ann(a)),
  enum: (xs: readonly string[], a?: Ann) => pipe(v.picklist(xs), ann(a)),
  array: (items: A, a?: Ann) => pipe(v.array(items), ann(a)),
  object: (p: Record<string, A>, a?: Ann & { strict?: boolean }) =>
    pipe(a?.strict ? v.strictObject(p) : v.object(p), ann(a)),
  strict: (p: Record<string, A>, a?: Ann) => pipe(v.strictObject(p), ann(a)),
  record: (x: A, a?: Ann) => pipe(v.record(v.string(), x), ann(a)),
  union: (xs: A[], a?: Ann) => pipe(v.union(xs), ann(a)),
  nullable: (x: A, a?: Ann) => pipe(v.nullable(x), ann(a)),
  optional: (x: A) => v.optional(x),
  describe: (x: A, d: string) => v.pipe(x, v.description(d)),
};

export const jsonOf = (x: A) => {
  const { $schema: _, ...rest } = toJsonSchema(x, { target: "draft-2020-12" }) as Record<
    string,
    unknown
  >;
  return rest;
};
export const check = (x: A, value: unknown) => v.safeParse(x, value).success;
