// PROTOTYPE (statewalker/statewalker-root#961): the contract half of the ADR
// fragment-declaration-api, over today's core.kernel without changing it.
//
//   commandToken(id, { input, output, errors })   point 6: the three schemas, types inferred
//   jsonSchemaOf(schema)                           point 7: plain JSON Schema at run time
//   validate(schema, value)                        point 9: @cfworker/json-schema behind it
//   fail(Token, code, data)                        point 10: a declared error
//   changeToken<T>(id)                             point 12: a type only (#497's, without its hub)
//
// A schema is plain JSON Schema, or a Standard JSON Schema object (`~standard.jsonSchema`), which
// is converted once, here, when the token is made. The S4 build step (scripts/build-api.ts) does
// the same conversion ahead of time and writes api.json; a fragment built that way loads no
// validation library at run time.

import { Validator } from "@cfworker/json-schema";
import type { StandardJSONSchemaV1, StandardTypedV1 } from "@standard-schema/spec";
import {
  type CommandAccess,
  type CommandToken,
  type HttpRoute,
  type JsonSchema as KernelJsonSchema,
  commandToken as kernelCommandToken,
} from "@statewalker/core.kernel";

/** Plain JSON Schema (draft 2020-12), as the runtime holds it. */
export type JsonSchema = Record<string, unknown>;

/** What a contract may be written as: plain JSON Schema, or a Standard JSON Schema object (Valibot
 * through `toStandardJsonSchema`, zod 4, ArkType). */
export type Schema = JsonSchema | StandardJSONSchemaV1;

type InputOf<S> = S extends StandardTypedV1 ? StandardTypedV1.InferInput<S> : unknown;
type OutputOf<S> = S extends StandardTypedV1 ? StandardTypedV1.InferOutput<S> : unknown;

const isStandard = (s: Schema): s is StandardJSONSchemaV1 =>
  typeof (s as StandardJSONSchemaV1)["~standard"]?.jsonSchema?.input === "function";

/** `schema` as plain JSON Schema 2020-12: converted from a Standard JSON Schema object, or as is.
 * A refinement JSON Schema cannot say makes the library throw (ADR point 8: the build fails). */
export function jsonSchemaOf(schema: Schema, io: "input" | "output" = "input"): JsonSchema {
  if (!isStandard(schema)) return schema;
  const { $schema: _, ...plain } = schema["~standard"].jsonSchema[io]({ target: "draft-2020-12" });
  return plain;
}

/** No declared errors. */
type NoErrors = Record<never, never>;

/** A command's token: the kernel's, with its output and declared errors. */
export interface Command<A = unknown, R = unknown, E extends Record<string, unknown> = NoErrors>
  extends CommandToken<A, R> {
  /** Its input, plain JSON Schema (the kernel's type names only the keywords it checked). */
  readonly input?: KernelJsonSchema & JsonSchema;
  readonly output?: JsonSchema;
  /** Its declared errors, by code: each one's `data` schema (ADR point 10). */
  readonly errors?: { readonly [K in keyof E]: JsonSchema };
  /** Phantom: the errors' data types. */
  readonly "~errors"?: E;
}

/** A command token: its arguments' and result's types are inferred from `input` and `output`, its
 * errors' from `errors` (ADR point 6). */
export function commandToken<
  I extends Schema = JsonSchema,
  O extends Schema = JsonSchema,
  E extends Record<string, Schema> = NoErrors,
>(
  id: string,
  o: {
    access?: CommandAccess;
    expose?: readonly string[];
    http?: HttpRoute;
    input?: I;
    output?: O;
    errors?: E;
  } = {},
): Command<
  I extends StandardTypedV1 ? InputOf<I> : Record<string, unknown>,
  O extends StandardTypedV1 ? OutputOf<O> : unknown,
  { [K in keyof E]: OutputOf<E[K]> }
> {
  const input = o.input ? jsonSchemaOf(o.input) : undefined;
  const token = kernelCommandToken(id, {
    ...(o.access ? { access: o.access } : {}),
    ...(o.expose ? { expose: o.expose } : {}),
    ...(o.http ? { http: o.http } : {}),
    // today's runtime reads `input` for MCP's inputSchema and checks it with its own subset
    // (unknown keywords ignored); the shim checks it again, fully (command(), declare.ts)
    ...(input ? { input: input as KernelJsonSchema } : {}),
  });
  return {
    ...token,
    ...(o.output ? { output: jsonSchemaOf(o.output, "output") } : {}),
    ...(o.errors
      ? {
          errors: Object.fromEntries(
            Object.entries(o.errors).map(([code, s]) => [code, jsonSchemaOf(s, "output")]),
          ),
        }
      : {}),
  } as never;
}

// ---- validation (ADR point 9) ---------------------------------------------------------------

/** One thing wrong with a value: where (a JSON Pointer) and what. */
export interface Problem {
  at: string;
  message: string;
}

const validators = new WeakMap<object, Validator>();

/** What is wrong with `value` against `schema` (none when it fits): the kernel's one validator,
 * here @cfworker/json-schema, swappable behind this function. */
export function validate(schema: object, value: unknown): Problem[] {
  let v = validators.get(schema);
  if (!v) {
    v = new Validator(schema as never, "2020-12", false);
    validators.set(schema, v);
  }
  const { valid, errors } = v.validate(value);
  if (valid) return [];
  // cfworker reports every enclosing keyword too ("properties", "allOf"): keep the leaves
  const leaves = errors.filter(
    (e) => !["properties", "items", "allOf", "anyOf", "$ref"].includes(e.keyword),
  );
  return (leaves.length ? leaves : errors).map((e) => ({
    at: e.instanceLocation.replace(/^#/, "") || "/",
    message: e.error,
  }));
}

// ---- declared errors (ADR point 10) -----------------------------------------------------------

/** The error a handler throws with `fail`: the runtime turns it into `{ code, message, data }`. */
export class DeclaredError extends Error {
  readonly command: string;
  readonly code: string;
  readonly data: unknown;
  constructor(command: string, code: string, data: unknown) {
    super(code);
    this.name = "DeclaredError";
    this.command = command;
    this.code = code;
    this.data = data;
  }
}

/** Ends a command with one of its token's declared errors. */
export function fail<E extends Record<string, unknown>, K extends keyof E & string>(
  token: Command<unknown, unknown, E> | Command<never, unknown, E>,
  code: K,
  data: E[K],
): never {
  throw new DeclaredError(token.id, code, data);
}

/** What a caller is answered when a command fails: a declared error, `invalid-input` (the
 * arguments do not fit `input`), or `internal` (anything else: its details only in the log). */
export interface CommandError {
  code: string;
  message: string;
  data?: unknown;
}

/** The error a command's caller gets, as an Error (today's runtime passes `message` on; the
 * shim also sets `code` and `data`, and puts the wire form in `wire`). */
export class CommandFailure extends Error {
  readonly code: string;
  readonly data?: unknown;
  readonly wire: CommandError;
  constructor(wire: CommandError) {
    super(wire.message);
    this.wire = wire;
    this.name = "CommandFailure";
    this.code = wire.code;
    if (wire.data !== undefined) this.data = wire.data;
  }
}

// ---- typed changes (ADR point 12; #497's changeToken, its hub in the shim) --------------------

/** A typed change an adapter or the server part announces; views declare which reload them
 * (`viewType({ on })`). `T` must be cloneable. A type only: no schema (ADR point 12). */
export interface ChangeToken<T> {
  readonly kind: "change";
  readonly id: string;
  /** Phantom. */
  readonly "~payload"?: T;
}

export const changeToken = <T = Record<string, never>>(id: string): ChangeToken<T> => ({
  kind: "change",
  id,
});

/** The event a server part emits for a change (`ctx.emit(changed(Token, payload))`): the shim's
 * runtime half hears it and reloads the views that declared it. */
export interface ChangeEvent {
  change: string;
  payload: unknown;
}
export const changed = <T>(token: ChangeToken<T>, payload: T): ChangeEvent => ({
  change: token.id,
  payload,
});
export const isChangeEvent = (e: unknown): e is ChangeEvent =>
  typeof (e as ChangeEvent | undefined)?.change === "string";
