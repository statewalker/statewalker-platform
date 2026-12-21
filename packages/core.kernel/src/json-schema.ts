// The contracts of commands (ADR fragment-declaration-api, points 7 to 9;
// statewalker/statewalker-root#1004): a command token's `input`, `output` and `errors` are plain
// JSON Schema 2020-12 at run time. An author may write them in any Standard JSON Schema library
// (Valibot through `toStandardJsonSchema`, zod 4, TypeBox, ArkType): `jsonSchemaOf` converts such
// a schema once, when the token is made, and the token keeps the plain JSON Schema only. The
// kernel checks values with one validator, @cfworker/json-schema, behind its own `validate`, so
// the validator can be swapped; it replaced the hand-written subset of the first tokens.

import { Validator } from "@cfworker/json-schema";

/** A JSON Schema (2020-12), as the runtime holds it: plain data. The named keywords are those the
 * first tokens used; any other keyword is allowed (lengths, ranges, patterns, `$defs`, …). */
export interface JsonSchema {
  type?: "object" | "string" | "number" | "integer" | "boolean" | "array" | "null" | string[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean | JsonSchema;
  enum?: unknown[];
  items?: JsonSchema;
  [keyword: string]: unknown;
}

// ---- Standard JSON Schema (https://standardschema.dev): its interfaces copied, as the spec
// suggests, so the kernel depends on no schema library ------------------------------------------

/** What a Standard Schema object carries: its library, and its types for the compiler. */
export interface StandardTypedProps<Input = unknown, Output = Input> {
  readonly version: 1;
  readonly vendor: string;
  readonly types?: { readonly input: Input; readonly output: Output } | undefined;
}

/** A Standard JSON Schema object: a schema of a library that converts itself to JSON Schema. */
export interface StandardJSONSchemaV1<Input = unknown, Output = Input> {
  readonly "~standard": StandardTypedProps<Input, Output> & {
    readonly jsonSchema: {
      readonly input: (options: { readonly target: string }) => Record<string, unknown>;
      readonly output: (options: { readonly target: string }) => Record<string, unknown>;
    };
  };
}

/** What a contract may be written as: plain JSON Schema, or a Standard JSON Schema object. */
export type Schema = JsonSchema | StandardJSONSchemaV1;

/** The type a value fits `S` with before it is parsed (a command's arguments). */
export type InputOf<S> = S extends { readonly "~standard": { readonly types?: infer T } }
  ? NonNullable<T> extends { readonly input: infer I }
    ? I
    : unknown
  : unknown;

/** The type a value has once `S` parsed it (a command's result, an error's data). */
export type OutputOf<S> = S extends { readonly "~standard": { readonly types?: infer T } }
  ? NonNullable<T> extends { readonly output: infer O }
    ? O
    : unknown
  : unknown;

const isStandard = (s: Schema): s is StandardJSONSchemaV1 =>
  typeof (s as StandardJSONSchemaV1)["~standard"]?.jsonSchema?.input === "function";

/**
 * `schema` as plain JSON Schema 2020-12: converted from a Standard JSON Schema object (its
 * `input` side for a command's arguments, its `output` side for results and errors' data), or
 * returned as it is. A refinement JSON Schema cannot say (a `.refine()`, a transform) makes the
 * library throw: what agents see is what is checked (ADR point 8).
 */
export function jsonSchemaOf(schema: Schema, io: "input" | "output" = "input"): JsonSchema {
  if (!isStandard(schema)) return schema;
  const convert = schema["~standard"].jsonSchema;
  // a library's input side skips a transform (it runs after the check), but a handler would get
  // the value untransformed: converting the output side too refuses it
  if (io === "input") convert.output({ target: "draft-2020-12" });
  const { $schema: _, ...plain } = convert[io]({ target: "draft-2020-12" });
  return plain as JsonSchema;
}

// ---- validation -------------------------------------------------------------------------------

/** One thing wrong with a value: where (a JSON Pointer into it, "/" for the value itself) and
 * what, in the validator's words (English). */
export interface Problem {
  at: string;
  message: string;
}

/** The keywords that only report that something below them failed. */
const ENCLOSING = new Set([
  "properties",
  "items",
  "prefixItems",
  "additionalProperties",
  "allOf",
  "anyOf",
  "oneOf",
  "$ref",
]);

const validators = new WeakMap<object, Validator>();

/** What is wrong with `value` against `schema`: none when it fits. One validator per schema
 * object, kept while the schema lives. */
/** `value` as JSON reads it: an `undefined` property is absent, an `undefined` item is null. The
 * validator refuses `undefined` outright, and an in-process caller or handler may leave optional
 * keys undefined. Copies only what holds an `undefined`. */
function asJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    let copy: unknown[] | undefined;
    value.forEach((item, i) => {
      const json = item === undefined ? null : asJson(item);
      if (json === item) return;
      copy ??= value.slice();
      copy[i] = json;
    });
    return copy ?? value;
  }
  if (
    value === null ||
    typeof value !== "object" ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return value;
  let copy: Record<string, unknown> | undefined;
  for (const [key, item] of Object.entries(value)) {
    const json = item === undefined ? undefined : asJson(item);
    if (json !== item || item === undefined) {
      copy ??= { ...(value as Record<string, unknown>) };
      if (json === undefined) delete copy[key];
      else copy[key] = json;
    }
  }
  return copy ?? value;
}

export function validate(schema: JsonSchema | object, value: unknown): Problem[] {
  let validator = validators.get(schema);
  if (!validator) {
    validator = new Validator(schema as never, "2020-12", false);
    validators.set(schema, validator);
  }
  const { valid, errors } = validator.validate(asJson(value));
  if (valid) return [];
  // the validator reports every enclosing keyword too: keep the leaves
  const leaves = errors.filter((e) => !ENCLOSING.has(e.keyword));
  const seen = new Set<string>();
  return (leaves.length ? leaves : errors).flatMap((e) => {
    const at = decodeURIComponent(e.instanceLocation.replace(/^#/, "")) || "/";
    // a `false` schema is what `additionalProperties: false` puts under a property not declared
    const message = e.keyword === "false" ? "Not expected." : e.error;
    const key = `${at}\n${message}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ at, message }];
  });
}
