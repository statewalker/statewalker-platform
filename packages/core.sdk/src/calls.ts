// Commands called as functions (prototype P5, statewalker-root research
// fragment-declaration-alternatives/09-transparent-commands.md):
//
//   callOf(runtime, Token)          a typed function running the command: `await greet({ name })`
//   commandsOf(runtime, api)        a fragment's commands by name: `hello.greet({ name })`
//   call.settle(input)              `{ value }` or `{ error: { code, message, data } }`, the wire's
//                                   shape, typed by the token's declared errors
//
// Nothing here runs a command itself: a call is `runtime.run(Token, input)`, so it takes the path
// every caller takes (the registry's command, the runtime's input, output and failure checks, the
// access check of a caller's call, `withCaller`). In a command or a view's action, `ctx.command`
// and `ctx.commands` are these over the call's runtime, so they act as its caller. A call needs
// only the token, which is data in the other fragment's `api.ts`: never its code.

import type { CommandError, CommandFailure } from "./errors.js";
import type { ArgsOf, CommandToken, ErrorsOf, ResultOf } from "./tokens.js";

// biome-ignore lint/suspicious/noExplicitAny: a token of any contract
type AnyCommandToken = CommandToken<any, any, any>;

/** What runs a command: the runtime (`RuntimeApi`, a command's `ctx.runtime`) or a test
 * application (`app.run`, `{ run: (t, a) => app.runAs("bob", t, a) }`). */
export interface CommandRunner {
  // biome-ignore lint/suspicious/noExplicitAny: the token's arguments, typed by `callOf`
  run(command: AnyCommandToken, args: any): Promise<unknown>;
}

/** A command's failure as `settle` answers it: one of its declared errors, typed, or the
 * runtime's own. */
export type CommandErrorOf<K> =
  | {
      [C in keyof ErrorsOf<K> & string]: { code: C; message: string; data: ErrorsOf<K>[C] };
    }[keyof ErrorsOf<K> & string]
  | {
      code: "invalid-input";
      message: string;
      data: { problems: { at: string; message: string }[] };
    }
  | { code: "storage-refused"; message: string; data: { reason: string } }
  | { code: "internal"; message: string };

/** What `settle` answers: the JSON API's `{ value }`, or the declared error's envelope. */
export type Settled<K> = { value: ResultOf<K> } | { error: CommandErrorOf<K> };

/** Its arguments, optional when the token's input requires none. */
type InputOf<K> = Partial<ArgsOf<K>> extends ArgsOf<K> ? [input?: ArgsOf<K>] : [input: ArgsOf<K>];

/** A command as a function: it resolves with the result, or rejects with its `CommandFailure`
 * (`isFail(e, Token, code)` tells it); `settle` answers either as data. */
export type Call<K extends AnyCommandToken> = ((...input: InputOf<K>) => Promise<ResultOf<K>>) & {
  readonly id: string;
  settle(...input: InputOf<K>): Promise<Settled<K>>;
};

/** The commands among an api module's exports, by their names with a lower-case first letter
 * (`Greet` → `greet`). */
export type Calls<Api> = {
  readonly [N in keyof Api as Api[N] extends AnyCommandToken
    ? N extends string
      ? Uncapitalize<N>
      : never
    : never]: Api[N] extends AnyCommandToken ? Call<Api[N]> : never;
};

const isCommandToken = (value: unknown): value is AnyCommandToken =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "command" &&
  typeof (value as { id?: unknown }).id === "string";

/** `token` as a function over `runtime.run`: the same path as any call of it. */
export function callOf<K extends AnyCommandToken>(runtime: CommandRunner, token: K): Call<K> {
  const call = (input?: unknown) =>
    runtime.run(token, (input ?? {}) as never) as Promise<ResultOf<K>>;
  const settle = async (input?: unknown): Promise<Settled<K>> => {
    try {
      return { value: await call(input) };
    } catch (e) {
      // only a command's failure is data: a refusal (AuthError) or a bug stays thrown
      if (!(e instanceof Error) || e.name !== "CommandFailure") throw e;
      const f = e as CommandFailure;
      const error: CommandError = {
        code: f.code,
        message: f.message,
        ...(f.data !== undefined ? { data: f.data } : {}),
      };
      return { error: error as CommandErrorOf<K> };
    }
  };
  return Object.freeze(Object.assign(call, { id: token.id, settle })) as unknown as Call<K>;
}

/** The command tokens among `api`'s values (an `api.ts` module: `import * as Hello from
 * "…/api"`), each as a function (`callOf`), by its export name with a lower-case first letter.
 * A frozen object with those names only: no `then`, no other export. */
export function commandsOf<Api extends object>(runtime: CommandRunner, api: Api): Calls<Api> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(api)) {
    if (!isCommandToken(value)) continue;
    const key = name.charAt(0).toLowerCase() + name.slice(1);
    if (key in out) throw new Error(`commandsOf: two commands are named "${key}"`);
    out[key] = callOf(runtime, value);
  }
  return Object.freeze(out) as Calls<Api>;
}
