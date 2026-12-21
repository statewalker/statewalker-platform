// The kernel's own schema API (`@statewalker/core.kernel/schema`; research
// fragment-declaration-alternatives/08, a prototype): builders whose result IS plain JSON Schema
// 2020-12 (what api.json, MCP, OpenAPI and agents read), typed for the compiler and carrying
// Standard Schema's `~standard` (validate, StandardSchemaV1) and Standard JSON Schema's
// (`jsonSchema`, StandardJSONSchemaV1), so a command token, another fragment or any Standard
// Schema consumer takes it as it is. No schema library: values are checked by the kernel's one
// validator (`validate`, @cfworker/json-schema). Only what JSON Schema says can be said, so what
// agents see is what is checked by construction (no refinements, no transforms); anything else
// JSON Schema allows (`$ref`, `$defs`, `patternProperties`, formats) goes through `json<T>()`.

import type { JsonSchema, Problem } from "./json-schema.js";
import {
  type CommandAccess,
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

/** A kernel schema: plain JSON Schema (its enumerable keys), a Standard Schema and a Standard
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

/** The type a value has once `S` checked it. */
export type Infer<S> = S extends Schema<infer O, unknown> ? O : never;

/** A property may be any schema, optional or not. */
type Shape = Readonly<Record<string, Schema>>;
type Simplify<T> = { [K in keyof T]: T[K] } & {};
type OptionalKeys<P extends Shape> = {
  [K in keyof P]: P[K] extends { readonly "~optional": true } ? K : never;
}[keyof P];
/** The object a shape describes: optional properties may be missing or undefined. */
export type ObjectOf<P extends Shape> = Simplify<
  { -readonly [K in Exclude<keyof P, OptionalKeys<P>>]: Infer<P[K]> } & {
    -readonly [K in OptionalKeys<P>]?: Infer<P[K]> | undefined;
  }
>;

/** Annotations every builder takes. `examples`/`default` are annotations only: nothing is
 * filled in. */
export interface Annotations {
  description?: string;
  title?: string;
  examples?: readonly unknown[];
  default?: unknown;
}

// ---- the validator -------------------------------------------------------------------------------

/** What checks a value against plain JSON Schema: the kernel's `validate`. */
export type Validator = (schema: object, value: unknown) => Problem[];
let check: Validator | undefined;

/**
 * Installs the validator `~standard.validate` uses. The app runtime installs the kernel's
 * `validate` (@cfworker/json-schema) when it loads; nothing here imports it, so a bundle that
 * only declares schemas (a server part, ADR fragment-declaration-api point 9) carries no
 * validator. A server part that wants to check values installs it itself.
 */
export function installValidator(validator: Validator): void {
  check = validator;
}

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

/** `json` as a kernel schema of type `T`: its keys in the order given, annotations last. */
function make<T>(
  json: Record<string, unknown>,
  annotations: Annotations = {},
  optional = false,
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
      if (!check) throw new Error("No validator installed: values are checked in the app runtime");
      const problems = check(plainCopy(), value);
      return problems.length
        ? { issues: problems.map((p) => ({ message: p.message, path: at(p.at) })) }
        : { value: value as T };
    },
    jsonSchema: { input: () => plain(schema), output: () => plain(schema) },
  };
  Object.defineProperty(schema, "~standard", { value: Object.freeze(standard) });
  if (optional) Object.defineProperty(schema, "~optional", { value: true });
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

function string(o?: StringOptions): Schema<string> {
  const [rest, a] = split(o);
  // the options' order is the JSON's, as a Valibot pipe's; a RegExp is its source
  const json = Object.entries(rest).map(([k, v]) => [k, v instanceof RegExp ? v.source : v]);
  return make({ type: "string", ...defined(Object.fromEntries(json)) }, a);
}
const numeric =
  (type: "number" | "integer") =>
  (o?: NumberOptions): Schema<number> => {
    const [rest, a] = split(o);
    return make({ type, ...defined(rest) }, a);
  };

function object<P extends Shape>(properties: P, o?: ObjectOptions): Schema<ObjectOf<P>> {
  const [{ strict }, a] = split(o);
  const required = Object.keys(properties).filter(
    (k) => !(properties[k] as Partial<Optional<Schema>>)["~optional"],
  );
  return make(
    {
      type: "object",
      properties,
      required,
      ...(strict ? { additionalProperties: false } : {}),
    },
    a,
  );
}

export const s = {
  string,
  number: numeric("number"),
  integer: numeric("integer"),
  boolean: (a?: Annotations): Schema<boolean> => make({ type: "boolean" }, a),
  null: (a?: Annotations): Schema<null> => make({ type: "null" }, a),
  /** Any value (`{}`). */
  unknown: (a?: Annotations): Schema<unknown> => make({}, a),
  literal: <const V extends string | number | boolean | null>(
    value: V,
    a?: Annotations,
  ): Schema<V> => make({ const: value }, a),
  enum: <const V extends readonly (string | number)[]>(
    values: V,
    a?: Annotations,
  ): Schema<V[number]> => {
    // `type` as well when the values are of one, as Valibot's picklist writes it
    const types = new Set(values.map((x) => typeof x));
    const [only] = types;
    return make({ enum: values, ...(types.size === 1 ? { type: only } : {}) }, a);
  },
  array: <S extends Schema>(items: S, o?: ArrayOptions): Schema<Infer<S>[]> => {
    const [rest, a] = split(o);
    return make({ type: "array", items, ...defined(rest) }, a);
  },
  object,
  /** `object(properties, { strict: true })`: what a command's input usually is. */
  strict: <P extends Shape>(properties: P, a?: Annotations): Schema<ObjectOf<P>> =>
    object(properties, { ...a, strict: true }),
  /** A map of string keys to values of one schema. */
  record: <S extends Schema>(values: S, a?: Annotations): Schema<Record<string, Infer<S>>> =>
    make({ type: "object", propertyNames: { type: "string" }, additionalProperties: values }, a),
  union: <const S extends readonly Schema[]>(of: S, a?: Annotations): Schema<Infer<S[number]>> =>
    make({ anyOf: of }, a),
  nullable: <S extends Schema>(of: S, a?: Annotations): Schema<Infer<S> | null> =>
    make({ anyOf: [of, { type: "null" }] }, a),
  /** The property may be missing (in an object). */
  optional: <S extends Schema>(of: S): Optional<S> => make(plain(of), {}, true) as never,
  /** `schema` with its description (or other annotations) set. */
  describe: <S extends Schema>(schema: S, a: Annotations | string): S =>
    make(plain(schema), typeof a === "string" ? { description: a } : a) as unknown as S,
  /** Plain JSON Schema the builders do not write (`$ref`/`$defs`, `patternProperties`,
   * `oneOf`, …), typed `T` by its author: the escape hatch, checked by the same validator. */
  json: <T = unknown>(schema: JsonSchema): Schema<T> => make(plain(schema)),
};

// ---- declaring commands with kernel schemas ----------------------------------------------------

/** A command's input, output or error data: a schema, or a record of them (a strict object). */
export type SchemaShape = Schema | Shape;
/** The schema a shape stands for. */
export type SchemaOfShape<S> = S extends Schema ? S : S extends Shape ? Schema<ObjectOf<S>> : never;

const isSchema = (x: SchemaShape): x is Schema =>
  typeof (x as { "~standard"?: unknown })["~standard"] === "object";
/** A shape as a schema: a record is `s.strict(record)`. */
export const schemaOf = (shape: SchemaShape): Schema => (isSchema(shape) ? shape : s.strict(shape));

/** A command's declaration with kernel schemas (`declare(ID).command(local, …)`). */
export interface SchemaCommandDeclaration<
  I extends SchemaShape | undefined,
  O extends SchemaShape | undefined,
  E extends Readonly<Record<string, SchemaShape>>,
> {
  title: string;
  access?: CommandAccess;
  expose?: readonly string[];
  http?: HttpRoute;
  input?: I;
  output?: O;
  errors?: E;
}
type In<S> = S extends undefined ? Record<string, unknown> : Infer<SchemaOfShape<S>>;
type Out<S> = S extends undefined ? unknown : Infer<SchemaOfShape<S>>;

/** The token constructors of fragment `id`, its commands' schemas the kernel's. */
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
 * a record of schemas a strict object. The tokens are the kernel's (`declare`), plain JSON. */
export function declare(id: string): SchemaDeclare {
  const keys = declareKeys(id);
  return {
    ...keys,
    command(local, { input, output, errors, ...meta }) {
      return keys.command(local, {
        ...meta,
        ...(input ? { input: schemaOf(input) } : {}),
        ...(output ? { output: schemaOf(output) } : {}),
        ...(errors
          ? {
              errors: Object.fromEntries(
                Object.entries(errors).map(([code, x]) => [code, schemaOf(x)]),
              ),
            }
          : {}),
      }) as never;
    },
  };
}
