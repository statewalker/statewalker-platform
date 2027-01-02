// Declared errors and typed changes (ADR fragment-declaration-api, points 10 and 12;
// statewalker/statewalker-root#1004).
//
//   fail(Token, code, data)        a handler ends with one of its token's declared errors
//   CommandFailure                 what a caller catches: `code`, `message`, `data`
//   changed(Token, payload)        the event a server part emits for a typed change
//                                  (`ctx.emit(changed(GreetingsChanged, { count }))`)
//
// The runtime (statewalker/statewalker-root#1005) translates a declared error's message from the
// fragment's `error.<code>` text and turns anything else into `internal`; here the message is the
// error schema's English `description`, its `{field}`s filled from the data.

import type { ChangeToken, CommandToken } from "./tokens.js";

/** A command's failure as its caller is answered: a declared code, `invalid-input` (the arguments
 * do not fit the token's `input`: `data.problems`), `storage-refused` (a `StorageError`), or
 * `internal` (anything else, its details only in the log; `data.ref` finds them there). */
export interface CommandError {
  code: string;
  message: string;
  data?: unknown;
}

/** The error a command fails with: a declared one (`fail`), or one the runtime adds. */
export class CommandFailure extends Error implements CommandError {
  /** The command that failed. */
  readonly command: string;
  readonly code: string;
  readonly data?: unknown;
  constructor(command: string, error: CommandError) {
    super(error.message);
    this.name = "CommandFailure";
    this.command = command;
    this.code = error.code;
    if (error.data !== undefined) this.data = error.data;
  }

  /** The failure as the wire carries it. */
  toJSON(): CommandError {
    return {
      code: this.code,
      message: this.message,
      ...(this.data !== undefined ? { data: this.data } : {}),
    };
  }
}

/** Why a storage refuses what a command asks of it, in words for the person: a command that ends with
 * it fails with the runtime's code `storage-refused` and this message. So no address, key or path
 * of the host goes in it. */
export class StorageError extends Error {
  /** What refused it: its text is the runtime's `storage.<reason>` in the interface language. */
  readonly reason: string;
  constructor(reason: string, message: string) {
    super(message);
    this.name = "StorageError";
    this.reason = reason;
  }
}

/** Whether `e` is a `StorageError`, one that another copy of core.sdk made too. */
export const isStorageError = (e: unknown): e is StorageError =>
  e instanceof Error &&
  e.name === "StorageError" &&
  typeof (e as Partial<StorageError>).reason === "string";

/** How the wire answers a failure (ADR point 10; statewalker/statewalker-root#1006): the JSON API,
 * a command's routes and the edge, with the status for its code (`invalid-input` 400, a declared
 * code 422, `internal` 500; 401, 403 and 404 for a refusal). */
export interface ErrorEnvelope {
  error: CommandError;
}

/** The `CommandFailure` a client throws for a failed reply of the edge (`body`, with its HTTP
 * `status`): the envelope's code, message and data. A body without an envelope (a proxy's page, an
 * older edge's `{ error: <message> }`) is `internal`, its text the message. */
export function failureOf(
  body: unknown,
  status: number,
  command = "",
): CommandFailure & { status: number } {
  const error = (body as { error?: unknown } | null | undefined)?.error;
  const envelope =
    error && typeof error === "object" && typeof (error as CommandError).code === "string"
      ? (error as CommandError)
      : {
          code: "internal",
          message: typeof error === "string" && error ? error : `HTTP ${status}`,
        };
  const failure = new CommandFailure(command, {
    code: envelope.code,
    message: String(envelope.message ?? envelope.code),
    ...(envelope.data !== undefined ? { data: envelope.data } : {}),
  });
  return Object.assign(failure, { status });
}

/** `text` with each `{name}` replaced by `params[name]` (a string as it is, else its JSON). */
export function fillParams(text: string, params: unknown): string {
  const values = (params && typeof params === "object" ? params : {}) as Record<string, unknown>;
  return text.replace(/\{(\w+)\}/g, (m, k: string) =>
    k in values
      ? typeof values[k] === "string"
        ? (values[k] as string)
        : JSON.stringify(values[k])
      : m,
  );
}

/** Ends a command with one of its token's declared errors (ADR point 10): only a code the token
 * declares, with the data its schema says. Throws a `CommandFailure`. */
export function fail<E extends object, K extends keyof E & string>(
  token: CommandToken<never, unknown, E> | CommandToken<unknown, unknown, E>,
  code: K,
  data: E[K],
): never {
  const description = token.errors?.[code]?.description;
  throw new CommandFailure(token.id, {
    code,
    message: typeof description === "string" ? fillParams(description, data) : code,
    data,
  });
}

/** The event a server part emits for a typed change (`ctx.emit(changed(Token, payload))`): the
 * runtime half hears it and reloads the open views whose type declares the change. */
export interface ChangeEvent {
  change: string;
  payload: unknown;
}

export const changed = <T>(token: ChangeToken<T>, payload: T): ChangeEvent => ({
  change: token.id,
  payload,
});

export const isChangeEvent = (e: unknown): e is ChangeEvent =>
  typeof (e as ChangeEvent | undefined)?.change === "string" &&
  Object.keys(e as object).every((k) => k === "change" || k === "payload");

// ---- declared errors as data, and told by type (prototype P5) -------------------------------------

const FAILED = "~failed";

/** A declared error answered as data (prototype P5): what a server method returns for a command's
 * declared error, since an error crossing RPC keeps neither its class nor its fields. A command
 * declared with `via` fails with it (`fail(Token, code, data)`); a hand-written handler tells it
 * with `isFailed`. Plain, cloneable. */
export interface Failed<C extends string = string, D = unknown> {
  readonly [FAILED]: { readonly code: C; readonly data: D };
}

/** A declared error as data (`return failed("not-found", { job })` in a server method). */
export const failed = <const C extends string, D>(code: C, data: D): Failed<C, D> =>
  ({ [FAILED]: { code, data } }) as Failed<C, D>;

/** Whether `value` is a declared error answered as data (`failed(…)`). */
export const isFailed = (value: unknown): value is Failed =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Partial<Failed>)[FAILED]?.code === "string";

/** The codes every command may fail with besides its declared ones (the runtime's). */
export type RuntimeCodes = "invalid-input" | "internal" | "storage-refused";

/** A failure of `token` with `code`, typed: a declared code's `data` is its schema's type. */
export type FailureOf<E, C> = CommandFailure & {
  readonly code: C;
  readonly data: C extends keyof E
    ? E[C]
    : C extends "invalid-input"
      ? { problems: { at: string; message: string }[] }
      : undefined;
};

/** Whether `e` is `token`'s failure (with `code`, when given): a `CommandFailure` its command
 * threw, told by its shape, so one another copy of core.sdk made counts too. Narrows `e.code`
 * and `e.data` to the token's declared errors (`invalid-input`, `internal` too). */
export function isFail<
  E extends object,
  C extends (keyof E & string) | RuntimeCodes = (keyof E & string) | RuntimeCodes,
>(
  e: unknown,
  token: CommandToken<never, unknown, E> | CommandToken<unknown, unknown, E>,
  code?: C,
): e is FailureOf<E, C> {
  const f = e as Partial<CommandFailure> | undefined;
  return (
    e instanceof Error &&
    f?.name === "CommandFailure" &&
    f.command === token.id &&
    typeof f.code === "string" &&
    (code === undefined || f.code === code)
  );
}
