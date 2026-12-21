// The kernel's Valibot entry (`@statewalker/core.kernel/valibot`, prototype P1, H2): the one place
// `toStandardJsonSchema` is applied, so a fragment's `api.ts` writes Valibot schemas as they are,
// and a record of schemas means a strict object (`{ name: Name }` is
// `json(v.strictObject({ name: Name }))`). The tokens it makes are the kernel's (`declare`), their
// JSON Schema and their types the same as with the wrapper written by hand. Valibot and its
// converter are optional peer dependencies: only a fragment importing this entry needs them.

import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import type { NoErrors } from "./tokens.js";
import {
  type CommandAccess,
  type CommandToken,
  type Declare,
  declare as declareKeys,
  type HttpRoute,
} from "./tokens.js";

// biome-ignore lint/suspicious/noExplicitAny: a schema of any types
type AnySchema = v.BaseSchema<any, any, v.BaseIssue<unknown>>;
/** What a command's input, output or error data may be written as: a Valibot schema, or a record
 * of them (a strict object). */
export type ValibotShape = AnySchema | Readonly<Record<string, AnySchema>>;

/** The schema a shape stands for. */
export type SchemaOfShape<S> = S extends AnySchema
  ? S
  : S extends Record<string, AnySchema>
    ? v.StrictObjectSchema<S, undefined>
    : never;

/** A command's declaration in Valibot (`declare(ID).command(local, …)`). */
export interface ValibotCommandDeclaration<
  I extends ValibotShape | undefined,
  O extends ValibotShape | undefined,
  E extends Readonly<Record<string, ValibotShape>>,
> {
  title: string;
  access?: CommandAccess;
  expose?: readonly string[];
  http?: HttpRoute;
  input?: I;
  output?: O;
  errors?: E;
}

type In<S> = S extends undefined ? Record<string, unknown> : v.InferInput<SchemaOfShape<S>>;
type Out<S> = S extends undefined ? unknown : v.InferOutput<SchemaOfShape<S>>;

/** The token constructors of fragment `id`, its commands' schemas in Valibot. */
export interface ValibotDeclare extends Omit<Declare, "command"> {
  command<
    I extends ValibotShape | undefined = undefined,
    O extends ValibotShape | undefined = undefined,
    E extends Readonly<Record<string, ValibotShape>> = NoErrors,
  >(
    local: string,
    declaration: ValibotCommandDeclaration<I, O, E>,
  ): CommandToken<In<I>, Out<O>, { [K in keyof E]: Out<E[K]> }>;
}

const isSchema = (s: ValibotShape): s is AnySchema =>
  typeof (s as { "~standard"?: unknown })["~standard"] === "object";

/** A shape as a Standard JSON Schema object: a record becomes a strict object. */
export const schemaOf = (shape: ValibotShape) =>
  toStandardJsonSchema(
    isSchema(shape) ? shape : v.strictObject(shape as Record<string, AnySchema>),
  );

/** The token constructors of fragment `id` (`const { command, adapter, change } = declare(ID)`),
 * Valibot schemas taken as they are. */
export function declare(id: string): ValibotDeclare {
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
                Object.entries(errors).map(([code, s]) => [code, schemaOf(s)]),
              ),
            }
          : {}),
      }) as never;
    },
  };
}
