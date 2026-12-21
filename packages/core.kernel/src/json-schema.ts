// The contracts of commands (ADR fragment-declaration-api, points 7 to 9;
// statewalker/statewalker-root#1004): a command token's `input`, `output` and `errors` are plain
// JSON Schema 2020-12, what api.json, MCP, OpenAPI and agents read. An author may write them in
// any Standard JSON Schema library (Valibot through `toStandardJsonSchema`, zod 4, TypeBox,
// ArkType): `jsonSchemaOf` converts such a schema once, when the token is made. Values are checked
// by the schema's own `~standard.validate` (amendment of 2026-12-21 "Standard Schema is the
// validation API", statewalker/statewalker-root#1031), which the token keeps beside its JSON
// (tokens.ts); the kernel's `validate` is that call (schema.ts).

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

// ---- validation (schema.ts `validate`: each schema's own `~standard.validate`) ------------------

/** One thing wrong with a value: where (a JSON Pointer into it, "/" for the value itself) and
 * what, in the validator's words (English). */
export interface Problem {
  at: string;
  message: string;
}
