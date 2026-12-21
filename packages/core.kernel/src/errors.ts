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
 * do not fit the token's `input`: `data.problems`), or `internal` (anything else, its details only
 * in the log). */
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
