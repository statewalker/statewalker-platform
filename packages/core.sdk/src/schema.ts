// core.sdk's own schema API (`@statewalker/core.sdk/schema`; research
// fragment-declaration-alternatives/08, a prototype): builders whose result IS plain JSON Schema
// 2020-12 (what api.json, MCP, OpenAPI and agents read), typed for the compiler and carrying
// Standard Schema's `~standard` (validate, StandardSchemaV1) and Standard JSON Schema's
// (`jsonSchema`, StandardJSONSchemaV1), so a command token, another fragment or any Standard
// Schema consumer takes it as it is. No schema library: their `~standard.validate` checks values
// with @cfworker/json-schema (json-check.ts). Only what JSON Schema says can be said, so what
// agents see is what is checked by construction (no refinements, no transforms); anything else
// JSON Schema allows (`$ref`, `$defs`, `patternProperties`, formats) goes through `json<T>()`.
//
// Every check, of a command's input, output and errors' data and of a `state.put`, is the
// schema's own `~standard.validate` (amendment of 2026-12-21 "Standard Schema is the validation
// API", statewalker/statewalker-root#1031): an SDK schema checks with the checker above, a
// Valibot schema with Valibot, a zod schema with zod. `validate` here is that call; plain JSON
// Schema with no `~standard` is checked as `s.json(schema)`.

import { checkJson } from "./json-check.js";
import {
  type InputOf,
  type JsonSchema,
  jsonSchemaOf,
  type OutputOf,
  type Problem,
  type StandardJSONSchemaV1,
} from "./json-schema.js";
import { checkStandard, checkStandardAsync, hasValidate, type StandardSchema } from "./standard.js";

export { isAsyncSchema, type StandardSchema } from "./standard.js";

import {
  type CommandAccess,
  type CommandLabels,
  type CommandToken,
  type Declare,
  declare as declareKeys,
  type HttpRoute,
  type NoErrors,
} from "./tokens.js";

// ---- Standard Schema V1 (https://standardschema.dev), its interfaces copied as the spec says ----

/** A Standard Schema issue: what is wrong, and where. */
export interface StandardIssue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey> | undefined;
}

/** The result of a Standard Schema `validate`: the value, or what is wrong with it. */
export type StandardResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<StandardIssue> };

/** An SDK schema: plain JSON Schema (its enumerable keys), a Standard Schema and a Standard
 * JSON Schema (its `~standard`, not enumerable, so `JSON.stringify` gives the JSON Schema). */
export type Schema<Output = unknown, Input = Output> = JsonSchema & {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: "statewalker";
    readonly types?: { readonly input: Input; readonly output: Output } | undefined;
    readonly validate: (value: unknown) => StandardResult<Output>;
    readonly jsonSchema: {
      readonly input: (options: { readonly target: string }) => Record<string, unknown>;
      readonly output: (options: { readonly target: string }) => Record<string, unknown>;
    };
  };
};

/** A schema marked optional: an object leaves its property out of `required`. */
export type Optional<S extends Schema> = S & { readonly "~optional": true };

/** A family of stored keys, each value of schema `S` (`s.map(schema)`, state.ts). */
export type MapSchema<S extends Schema = Schema> = Schema<Record<string, Infer<S>>> & {
  readonly "~map": S;
};

// ---- library schemas (research 10): any Standard Schema, core.sdk's or a library's --------

/** What the compiler reads of a library's schema: Standard Schema's typed props
 * (StandardSchemaV1: Valibot, zod 4, ArkType, …). Structural: core.sdk imports no library. */
export interface StandardTyped<Input = unknown, Output = Input> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly types?: { readonly input: Input; readonly output: Output } | undefined;
  };
}

/** A schema core.sdk takes wherever it takes its own: an SDK schema, or a library's
 * Standard Schema object. Its JSON Schema comes from its `~standard.jsonSchema`
 * (StandardJSONSchemaV1: zod 4, ArkType, Valibot through `toStandardJsonSchema`), or from the
 * converter given to `declare(ID, { toJsonSchema })` / `s.from(x, toJsonSchema)`. */
export type SchemaLike = Schema | StandardTyped;

/** Turns a library schema into a Standard JSON Schema object (Valibot's
 * `toStandardJsonSchema`): for libraries whose schemas don't carry `~standard.jsonSchema`. */
// biome-ignore lint/suspicious/noExplicitAny: a converter of any library's schemas
export type ToJsonSchema = (schema: any) => StandardJSONSchemaV1;

/** The type a value has once `S` checked it (its output side). */
export type Infer<S> = S extends StandardTyped ? OutputOf<S> : never;
/** The type a value must have for `S` to accept it (its input side: what a command's handler
 * gets, since nothing parses with the library at run time). */
export type InferInput<S> = S extends StandardTyped ? InputOf<S> : never;

/** A property may be any schema, core.sdk's or a library's, optional or not. */
type Shape = Readonly<Record<string, SchemaLike>>;
type Simplify<T> = { [K in keyof T]: T[K] } & {};
/** Optional: an SDK schema marked so, or a library schema that accepts `undefined`. */
type OptionalKeys<P extends Shape> = {
  [K in keyof P]: P[K] extends { readonly "~optional": true }
    ? K
    : P[K] extends Schema
      ? never
      : undefined extends InferInput<P[K]>
        ? K
        : never;
}[keyof P];
/** The object a shape describes: optional properties may be missing or undefined. */
export type ObjectOf<P extends Shape> = Simplify<
  { -readonly [K in Exclude<keyof P, OptionalKeys<P>>]: Infer<P[K]> } & {
    -readonly [K in OptionalKeys<P>]?: Infer<P[K]> | undefined;
  }
>;
/** The same object on the input side. */
export type ObjectInputOf<P extends Shape> = Simplify<
  { -readonly [K in Exclude<keyof P, OptionalKeys<P>>]: InferInput<P[K]> } & {
    -readonly [K in OptionalKeys<P>]?: InferInput<P[K]> | undefined;
  }
>;
/** A library schema as an SDK schema: optional (in an object) when it accepts `undefined`, as
 * at run time. */
export type FromOf<S extends StandardTyped> =
  undefined extends InputOf<S>
    ? Optional<Schema<OutputOf<S>, InputOf<S>>>
    : Schema<OutputOf<S>, InputOf<S>>;
/** core.sdk schema a schema-like stands for. */
export type SchemaFrom<S> = S extends Schema ? S : Schema<Infer<S>, InferInput<S>>;

/** Annotations every builder takes. `examples`/`default` are annotations only: nothing is
 * filled in, except that a stored key never written reads its schema's `default` (`state`,
 * state.ts). */
export interface Annotations {
  description?: string;
  title?: string;
  examples?: readonly unknown[];
  default?: unknown;
}

/** A schema with its `default` set (`s.integer({ default: 0 })`): typed, so a stored key
 * declared with it reads without `undefined` (`state.get`, state.ts). */
export type WithDefault<S> = S & { readonly default: Infer<S> };
/** `S`, with its default when options `O` set one. */
export type Defaulted<S, O> = O extends { readonly default: infer V }
  ? [V] extends [undefined]
    ? S
    : WithDefault<S>
  : S;
/** A builder called without a default. */
type NoDefault = { readonly default?: undefined };
/** A builder's options, their `default` of the schema's type. */
type Opts<T, O = Annotations> = O & { default?: T };

// ---- making schemas ----------------------------------------------------------------------------

const plain = (s: object): Record<string, unknown> => JSON.parse(JSON.stringify(s));

const at = (pointer: string): PropertyKey[] =>
  pointer === "/"
    ? []
    : pointer
        .slice(1)
        .split("/")
        .map((p) => p.replaceAll("~1", "/").replaceAll("~0", "~"))
        .map((p) => (/^\d+$/.test(p) ? Number(p) : p));

/** `json` as an SDK schema of type `T`: its keys in the order given, annotations last. */
function make<T>(
  json: Record<string, unknown>,
  annotations: Annotations = {},
  optional = false,
  // a library schema's output side, when it differs (zod's `z.object` is closed on output)
  outputJson?: Record<string, unknown>,
  // non-enumerable marks, kept out of the JSON (`~map`)
  marks: Record<string, unknown> = {},
): Schema<T> {
  const schema: Record<string, unknown> = { ...json };
  for (const [k, v] of Object.entries(annotations)) if (v !== undefined) schema[k] = v;
  // one plain copy for the validator and for jsonSchema, made at the first use
  let copy: Record<string, unknown> | undefined;
  const plainCopy = () => {
    copy ??= plain(schema);
    return copy;
  };
  const standard = {
    version: 1,
    vendor: "statewalker",
    validate(value: unknown): StandardResult<T> {
      const problems = checkJson(plainCopy(), value);
      return problems.length
        ? { issues: problems.map((p) => ({ message: p.message, path: at(p.at) })) }
        : { value: value as T };
    },
    jsonSchema: {
      input: () => plain(schema),
      output: () => (outputJson ? plain(outputJson) : plain(schema)),
    },
  };
  Object.defineProperty(schema, "~standard", { value: Object.freeze(standard) });
  if (optional) Object.defineProperty(schema, "~optional", { value: true });
  for (const [k, value] of Object.entries(marks)) Object.defineProperty(schema, k, { value });
  return Object.freeze(schema) as Schema<T>;
}

function split<O extends Annotations>(o: O | undefined): [Record<string, unknown>, Annotations] {
  const { description, title, examples, default: dflt, ...rest } = o ?? ({} as O);
  return [rest as Record<string, unknown>, { description, title, examples, default: dflt }];
}
const defined = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

export interface StringOptions extends Annotations {
  minLength?: number;
  maxLength?: number;
  /** An ECMA-262 pattern, as JSON Schema reads it (unanchored). */
  pattern?: RegExp | string;
  /** A JSON Schema format (`date-time`, `email`, `uri`, `uuid`, …), checked by the validator. */
  format?: string;
}
export interface NumberOptions extends Annotations {
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  multipleOf?: number;
}
export interface ArrayOptions extends Annotations {
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
}
export interface ObjectOptions extends Annotations {
  /** No properties but those declared (`additionalProperties: false`). Default: open. */
  strict?: boolean;
}

const isKernel = (x: unknown): x is Schema =>
  (x as { "~standard"?: { vendor?: unknown } })?.["~standard"]?.vendor === "statewalker";
const hasJsonSchema = (x: unknown): x is StandardJSONSchemaV1 =>
  typeof (x as StandardJSONSchemaV1)?.["~standard"]?.jsonSchema?.input === "function";

/**
 * A library's schema as an SDK schema: its JSON Schema 2020-12 taken once (input side as the
 * schema, output side kept for results), its types the library's. From then on it is plain JSON,
 * checked by core.sdk's validator; the library is not asked again. A schema JSON Schema can't
 * say (a transform, a refinement) makes the library's converter throw (ADR point 8).
 */
function from<S extends StandardTyped>(schema: S, toJsonSchema?: ToJsonSchema): FromOf<S> {
  if (isKernel(schema)) return schema as never;
  const std = hasJsonSchema(schema) ? schema : toJsonSchema?.(schema);
  if (!std || !hasJsonSchema(std)) throw noJsonSchema(schema);
  const input = jsonSchemaOf(std, "input") as Record<string, unknown>;
  const output = jsonSchemaOf(std, "output") as Record<string, unknown>;
  const same = JSON.stringify(input) === JSON.stringify(output);
  // optional in an object when the library accepts `undefined` (`v.optional`, `.optional()`)
  return make(input, {}, optionalIn(schema), same ? undefined : output) as never;
}

/** A library's schema as a command's contract: itself when it carries `~standard.jsonSchema`,
 * else what its converter makes of it (Valibot's `toStandardJsonSchema`, which keeps Valibot's
 * `validate`). */
function libraryContract(schema: StandardTyped, toJsonSchema?: ToJsonSchema): StandardJSONSchemaV1 {
  const std = hasJsonSchema(schema) ? schema : toJsonSchema?.(schema);
  if (!std || !hasJsonSchema(std)) throw noJsonSchema(schema);
  return std;
}

const noJsonSchema = (schema: StandardTyped) =>
  new TypeError(
    `A ${schema["~standard"].vendor} schema without ~standard.jsonSchema: pass its converter ` +
      "(declare(ID, { toJsonSchema }) or s.from(schema, toJsonSchema))",
  );

/** Any schema-like as an SDK schema; plain JSON Schema as `s.json`. */
function schemaFrom(x: SchemaLike | JsonSchema, toJsonSchema?: ToJsonSchema): Schema {
  if (isKernel(x)) return x;
  if ((x as StandardTyped)["~standard"]) return from(x as StandardTyped, toJsonSchema);
  return make(plain(x));
}

/** A library schema is optional in an object when it accepts `undefined` (its own validate,
 * asked once at declaration; an async answer counts as required). */
function optionalIn(x: SchemaLike): boolean {
  if (isKernel(x)) return Boolean((x as Partial<Optional<Schema>>)["~optional"]);
  const validate = (x["~standard"] as { validate?: (v: unknown) => unknown }).validate;
  const r = validate?.(undefined) as { issues?: unknown; then?: unknown } | undefined;
  return !!r && typeof r.then !== "function" && !r.issues;
}

function string<const O extends Opts<string, StringOptions> = NoDefault>(
  o?: O,
): Defaulted<Schema<string>, O> {
  const [rest, a] = split(o);
  // the options' order is the JSON's, as a Valibot pipe's; a RegExp is its source
  const json = Object.entries(rest).map(([k, v]) => {
    if (!(v instanceof RegExp)) return [k, v];
    // a JSON Schema pattern has no flags: refuse one rather than check a different pattern
    if (v.flags && v.flags !== "u")
      throw new Error(`s.string: ${k} /${v.source}/${v.flags} has flags JSON Schema cannot carry`);
    return [k, v.source];
  });
  return make({ type: "string", ...defined(Object.fromEntries(json)) }, a) as never;
}
const numeric =
  (type: "number" | "integer") =>
  <const O extends Opts<number, NumberOptions> = NoDefault>(
    o?: O,
  ): Defaulted<Schema<number>, O> => {
    const [rest, a] = split(o);
    return make({ type, ...defined(rest) }, a) as never;
  };

function object<P extends Shape, const O extends Opts<ObjectOf<P>, ObjectOptions> = NoDefault>(
  properties: P,
  o?: O,
  toJsonSchema?: ToJsonSchema,
): Defaulted<Schema<ObjectOf<P>, ObjectInputOf<P>>, O> {
  const [{ strict }, a] = split(o);
  const required = Object.keys(properties).filter((k) => !optionalIn(properties[k] as SchemaLike));
  const own = Object.fromEntries(
    Object.entries(properties).map(([k, x]) => [k, schemaFrom(x, toJsonSchema)]),
  );
  return make(
    {
      type: "object",
      properties: own,
      required,
      ...(strict ? { additionalProperties: false } : {}),
    },
    a,
  ) as never;
}

/** Plain JSON Schema, typed `T` by its author (`s.json`); with a `default`, typed so. */
function json<T = unknown>(
  schema: JsonSchema,
  a: Annotations & { default: T },
): WithDefault<Schema<T>>;
function json<T = unknown>(schema: JsonSchema, a?: Annotations & NoDefault): Schema<T>;
function json(schema: JsonSchema, a?: Annotations): Schema {
  return make(plain(schema), a);
}

export const s = {
  string,
  number: numeric("number"),
  integer: numeric("integer"),
  boolean: <const O extends Opts<boolean> = NoDefault>(a?: O): Defaulted<Schema<boolean>, O> =>
    make({ type: "boolean" }, a) as never,
  null: (a?: Annotations): Schema<null> => make({ type: "null" }, a),
  /** Any value (`{}`). */
  unknown: (a?: Annotations): Schema<unknown> => make({}, a),
  literal: <const V extends string | number | boolean | null>(
    value: V,
    a?: Annotations,
  ): Schema<V> => make({ const: value }, a),
  enum: <const V extends readonly (string | number)[], const O extends Opts<V[number]> = NoDefault>(
    values: V,
    a?: O,
  ): Defaulted<Schema<V[number]>, O> => {
    // `type` as well when the values are of one, as Valibot's picklist writes it
    const types = new Set(values.map((x) => typeof x));
    const [only] = types;
    return make({ enum: values, ...(types.size === 1 ? { type: only } : {}) }, a) as never;
  },
  array: <S extends SchemaLike, const O extends Opts<Infer<S>[], ArrayOptions> = NoDefault>(
    items: S,
    o?: O,
  ): Defaulted<Schema<Infer<S>[], InferInput<S>[]>, O> => {
    const [rest, a] = split(o);
    return make({ type: "array", items: schemaFrom(items), ...defined(rest) }, a) as never;
  },
  object,
  /** `object(properties, { strict: true })`: what a command's input usually is. */
  strict: <P extends Shape, const O extends Opts<ObjectOf<P>> = NoDefault>(
    properties: P,
    a?: O,
  ): Defaulted<Schema<ObjectOf<P>, ObjectInputOf<P>>, O> =>
    object(properties, { ...a, strict: true }) as never,
  /** A map of string keys to values of one schema. */
  record: <S extends SchemaLike, const O extends Opts<Record<string, Infer<S>>> = NoDefault>(
    values: S,
    a?: O,
  ): Defaulted<Schema<Record<string, Infer<S>>>, O> =>
    make(
      {
        type: "object",
        propertyNames: { type: "string" },
        additionalProperties: schemaFrom(values),
      },
      a,
    ) as never,
  /** A family of stored keys (`state`, state.ts): `state.map(name).get(sub)` reads key
   * `<name>/<sub>`, each value checked by `of`. Its JSON Schema is a record's; its items' schema
   * is its `~map`. */
  map: <S extends SchemaLike>(of: S): MapSchema<SchemaFrom<S>> => {
    const item = schemaFrom(of);
    const json = { type: "object", propertyNames: { type: "string" }, additionalProperties: item };
    return make(json, {}, false, undefined, { "~map": item }) as never;
  },
  union: <
    const S extends readonly SchemaLike[],
    const O extends Opts<Infer<S[number]>> = NoDefault,
  >(
    of: S,
    a?: O,
  ): Defaulted<Schema<Infer<S[number]>>, O> =>
    make({ anyOf: of.map((x) => schemaFrom(x)) }, a) as never,
  nullable: <S extends SchemaLike, const O extends Opts<Infer<S> | null> = NoDefault>(
    of: S,
    a?: O,
  ): Defaulted<Schema<Infer<S> | null>, O> =>
    make({ anyOf: [schemaFrom(of), { type: "null" }] }, a) as never,
  /** The property may be missing (in an object). */
  optional: <S extends SchemaLike>(of: S): Optional<SchemaFrom<S>> =>
    make(plain(schemaFrom(of)), {}, true) as never,
  /** `schema` with its description (or other annotations) set. */
  describe: <S extends Schema>(schema: S, a: Annotations | string): S => {
    const ann = typeof a === "string" ? { description: a } : a;
    const json = plain(schema);
    // keep what `plain` drops: the optional mark, and a library schema's own output side
    const output = (
      schema as unknown as { "~standard"?: { jsonSchema?: { output?: () => object } } }
    )["~standard"]?.jsonSchema?.output?.();
    const outputJson =
      output && JSON.stringify(output) !== JSON.stringify(json)
        ? { ...(output as Record<string, unknown>), ...defined(ann as Record<string, unknown>) }
        : undefined;
    return make(
      json,
      ann,
      Boolean((schema as Partial<Optional<Schema>>)["~optional"]),
      outputJson,
    ) as unknown as S;
  },
  /** Plain JSON Schema the builders do not write (`$ref`/`$defs`, `patternProperties`,
   * `oneOf`, …), typed `T` by its author: the escape hatch, checked by the same validator. */
  json,
  /** A library's schema (Valibot, zod 4, ArkType, …) as an SDK schema: plain JSON from now on,
   * typed by the library. `toJsonSchema` for a library whose schemas carry no
   * `~standard.jsonSchema` (Valibot's `toStandardJsonSchema`). */
  from,
};

// ---- checking values: each schema's own `~standard.validate` (standard.ts) ----------------------

/** Plain JSON Schema as an SDK schema (`s.json`), one per schema object. */
const wrapped = new WeakMap<object, Schema>();
const standardOf = (schema: object): StandardSchema => {
  if (hasValidate(schema)) return schema;
  let own = wrapped.get(schema);
  if (!own) {
    own = json(schema as JsonSchema);
    wrapped.set(schema, own);
  }
  return own;
};

/**
 * What is wrong with `value` against `schema`, none when it fits: the schema's own
 * `~standard.validate` (Standard Schema V1, core.sdk's `s.*` or a library's), its issues as
 * problems (`at`, a JSON Pointer; `message`, the checker's words). Plain JSON Schema with no
 * `~standard` is checked as `s.json(schema)`. Synchronous: a schema that answers a Promise (an
 * async schema) throws here; `validateAsync` awaits it.
 */
export const validate = (schema: object, value: unknown): Problem[] =>
  checkStandard(standardOf(schema), value);

/** `validate`, awaiting a schema that answers a Promise (a command's checks may wait). */
export const validateAsync = (schema: object, value: unknown): Promise<Problem[]> =>
  checkStandardAsync(standardOf(schema), value);

// ---- declaring commands with SDK schemas ----------------------------------------------------

/** A command's input, output or error data: a schema (core.sdk's or a library's), or a record
 * of them (a strict object). */
export type SchemaShape = SchemaLike | Shape;
/** The schema a shape stands for. */
export type SchemaOfShape<S> = S extends StandardTyped
  ? SchemaFrom<S>
  : S extends Shape
    ? Schema<ObjectOf<S>, ObjectInputOf<S>>
    : never;

const isSchema = (x: SchemaShape): x is SchemaLike =>
  typeof (x as { "~standard"?: unknown })["~standard"] === "object";
/** A shape as an SDK schema: a library schema converted (`s.from`), a record
 * `s.strict(record)`. */
export const schemaOf = (shape: SchemaShape, toJsonSchema?: ToJsonSchema): Schema =>
  isSchema(shape)
    ? schemaFrom(shape, toJsonSchema)
    : object(shape as Shape, { strict: true }, toJsonSchema);

/** A command's declaration with SDK schemas (`declare(ID).command(local, …)`). */
export interface SchemaCommandDeclaration<
  I extends SchemaShape | undefined,
  O extends SchemaShape | undefined,
  E extends Readonly<Record<string, SchemaShape>>,
> extends CommandLabels {
  title: string;
  access?: CommandAccess;
  expose?: readonly string[];
  embed?: "at-once" | "once-asked";
  embedIn?: string;
  http?: HttpRoute;
  input?: I;
  output?: O;
  errors?: E;
}
type In<S> = S extends undefined ? Record<string, unknown> : InferInput<SchemaOfShape<S>>;
type Out<S> = S extends undefined ? unknown : Infer<SchemaOfShape<S>>;

/** The token constructors of fragment `id`, its commands' schemas core.sdk's. */
export interface SchemaDeclare extends Omit<Declare, "command"> {
  command<
    I extends SchemaShape | undefined = undefined,
    O extends SchemaShape | undefined = undefined,
    E extends Readonly<Record<string, SchemaShape>> = NoErrors,
  >(
    local: string,
    declaration: SchemaCommandDeclaration<I, O, E>,
  ): CommandToken<In<I>, Out<O>, { [K in keyof E]: Out<E[K]> }>;
}

/** The token constructors of fragment `id` (`const { command, adapter, change } = declare(ID)`),
 * a record of schemas a strict object. The tokens are core.sdk's (`declare`), plain JSON. */
export interface DeclareOptions {
  /** The converter of a library whose schemas carry no `~standard.jsonSchema` (Valibot's
   * `toStandardJsonSchema`), applied to each such schema the commands are given. */
  toJsonSchema?: ToJsonSchema;
}

export function declare(id: string, { toJsonSchema }: DeclareOptions = {}): SchemaDeclare {
  const keys = declareKeys(id);
  // a library's schema stays itself, so its own `validate` checks values (the token keeps it
  // beside its JSON, tokens.ts); a record of schemas is an SDK strict object
  const schemaOf_ = (x: SchemaShape) =>
    isSchema(x) && !isKernel(x) ? libraryContract(x, toJsonSchema) : schemaOf(x, toJsonSchema);
  return {
    ...keys,
    command(local, { input, output, errors, ...meta }) {
      return keys.command(local, {
        ...meta,
        ...(input ? { input: schemaOf_(input) } : {}),
        ...(output ? { output: schemaOf_(output) } : {}),
        ...(errors
          ? {
              errors: Object.fromEntries(
                Object.entries(errors).map(([code, x]) => [code, schemaOf_(x)]),
              ),
            }
          : {}),
      }) as never;
    },
  };
}
