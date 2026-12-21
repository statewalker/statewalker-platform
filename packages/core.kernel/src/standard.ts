// Checking a value with a Standard Schema (StandardSchemaV1, https://standardschema.dev): the
// schema's own `~standard.validate`, its issues turned into the kernel's problems (ADR
// fragment-declaration-api, amendment of 2026-12-21 "Standard Schema is the validation API";
// statewalker/statewalker-root#1031). No checker of its own: a kernel schema checks with
// @cfworker/json-schema (json-check.ts), a Valibot schema with Valibot. Stored state (state.ts)
// checks through this module alone, so the host's cell that opens it carries no validator.

import type { Problem } from "./json-schema.js";

/** What a Standard Schema's `validate` answers, as the kernel reads it: issues, or none. A
 * library's issue path holds keys or `{ key }` segments (Standard Schema's PathSegment). */
export interface StandardOutcome {
  readonly issues?:
    | ReadonlyArray<{
        readonly message: string;
        readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined;
      }>
    | undefined;
}

/** What checks values: a Standard Schema (StandardSchemaV1), the kernel's or a library's. Its
 * `validate` may answer a Promise (an async schema). */
export interface StandardSchema<Input = unknown, Output = Input> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly types?: { readonly input: Input; readonly output: Output } | undefined;
    readonly validate: (value: unknown) => StandardOutcome | Promise<StandardOutcome>;
  };
}

type Issue = NonNullable<StandardOutcome["issues"]>[number];

/** Whether `x` is a Standard Schema: it has its own `validate`. */
export const hasValidate = (x: unknown): x is StandardSchema =>
  typeof (x as Partial<StandardSchema>)?.["~standard"]?.validate === "function";

/** A Standard Schema issue's path as a JSON Pointer ("/" for the value itself). */
const pointerOf = (path: Issue["path"]): string =>
  path?.length
    ? path
        .map((p) => String(typeof p === "object" && p !== null ? p.key : p))
        .map((k) => `/${k.replaceAll("~", "~0").replaceAll("/", "~1")}`)
        .join("")
    : "/";

const problemsOf = (result: { readonly issues?: readonly Issue[] }): Problem[] =>
  (result.issues ?? []).map((i) => ({ at: pointerOf(i.path), message: i.message }));

const isPromise = (x: unknown): x is Promise<unknown> =>
  typeof (x as { then?: unknown } | null)?.then === "function";

/** What `schema`'s own `validate` finds wrong with `value`. Synchronous: a schema that answers a
 * Promise throws (the answer is dropped). */
export function checkStandard(schema: StandardSchema, value: unknown): Problem[] {
  const answer = schema["~standard"].validate(value);
  if (isPromise(answer)) {
    answer.catch(() => {});
    throw new TypeError(
      `an async schema (${schema["~standard"].vendor}) answered a Promise where a value is checked synchronously`,
    );
  }
  return problemsOf(answer);
}

/** `checkStandard`, awaiting a schema that answers a Promise. */
export async function checkStandardAsync(
  schema: StandardSchema,
  value: unknown,
): Promise<Problem[]> {
  return problemsOf(await schema["~standard"].validate(value));
}

/** Whether `schema` is async: its vendor says so (Valibot's `async: true`), or its `validate`
 * answers `probe` (its default, when it has one) with a Promise. */
export function isAsyncSchema(schema: StandardSchema, probe?: unknown): boolean {
  if ((schema as { async?: unknown }).async === true) return true;
  let answer: unknown;
  try {
    answer = schema["~standard"].validate(probe);
  } catch {
    return false; // it answered at once, if only by throwing (JSON Schema refuses `undefined`)
  }
  // an answer not awaited must not be an unhandled rejection
  if (isPromise(answer)) answer.catch(() => {});
  return isPromise(answer);
}
