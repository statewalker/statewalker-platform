// How the app runtime runs a command (ADR fragment-declaration-api, points 9 and 10, and the
// human's answers to the #961 prototype; statewalker/statewalker-root#1005). Every path a command
// is run by (the JSON API, MCP, an http-exposed command, a view's action, a command run by
// another) reaches it through the registry, so the registry's commands are wrapped here:
//
//   1. its input is checked against `input` before it runs: `invalid-input`, `data.problems`
//      `[{ at, message }]`, each problem told by its property's `description` (else by the
//      validator), under the runtime's text `error.invalid-input`;
//   2. a declared error (`fail(Token, code, data)`, data fitting the code's schema) is answered
//      `{ code, message, data }`, its message the fragment's `error.<code>` text, by default the
//      error schema's `description`, `data`'s fields as its parameters;
//   3. a storage's refusal (`StorageError`) is `storage-refused`, in its own words;
//   3b. anything else is `internal`: the runtime's `error.internal` text names the command and a
//      reference (`data.ref`) that finds the details in the log. This is all the failure itself
//      says, whoever it goes on to (a view of everybody, a notification, an agent). Why it failed
//      goes to the list of the person who ran it alone (`Listener`), and only for one who
//      administers the runtime, without paths, addresses' secrets or keys (`shownError`);
//   4. its result is checked against `output`: a mismatch is `internal`, logged;
//   5. a nested command's failure keeps its code only if this command declares it with a schema
//      its data fits; otherwise it is `internal`.
//
// Each check is the schema's own `~standard.validate`, the one its token declares (amendment of
// 2026-12-21 "Standard Schema is the validation API", statewalker/statewalker-root#1031): an SDK
// schema's (`s.*`, @cfworker/json-schema), a Valibot schema's, or plain JSON Schema's as
// `s.json`. An async schema is awaited. A refusal (`AuthError`, a bad request) is not a failure of the command and passes as it
// is.

import {
  type Command,
  CommandFailure,
  type FailedCommand,
  fillParams,
  isStorageError,
  type JsonSchema,
  type Problem,
  Registry,
  type StorageError,
  shownPath,
  Texts,
  validateAsync,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";

/** The namespace of the runtime's own texts. */
export const RUNTIME_TEXTS = "runtime";

/** The runtime's own texts, in English (the runtime's l10n; other languages come as packs of
 * namespace `runtime`). */
export const RUNTIME_MESSAGES = {
  "error.invalid-input": "Invalid arguments: {problems}",
  "error.internal":
    'Something went wrong in "{title}". The server\'s log has the details under {ref}',
  "error.internal.told":
    'Something went wrong in "{title}": {reason} (in the server\'s log: {ref})',
  "storage.protected":
    "The browser does not let a page write in a .git folder of your computer, so nothing was written there. Change what is in it with a program on your computer.",
  "storage.full":
    "Your storage here is full: delete files or applications you no longer need, or ask a keeper of this server for more",
  "storage.missing": "This browser does not hold this folder: mount it here again",
  "storage.access":
    "The browser asks for access to this folder again: Reconnect it in the explorer",
  // the person closed the question for the vault's password
  "storage.vault":
    "Your vault was not opened, so nothing was kept in it or read from it. Do it again and give the vault's password.",
  "error.unconfirmed":
    "{title} asks a person first, and nobody is there to answer: nothing was changed. Open the application in a browser, signed in as the same person, and call again: the question appears there. Or use a client that passes questions on to its person (MCP elicitation).",
  "error.unconfirmed-by": "An agent's `confirm: false` is not taken for a person's yes.",
  "slot.repeated": "Already shown above",
  "slot.deep": "Not shown here: too many views inside one another",
  "slot.full": "Not shown here: too many views in this one",
  "slot.large": "Not shown here: too large",
  "slot.empty": "Nothing to show",
  "slot.unknown": "There is no command {command} here",
  "slot.refused": "{title} can't be run from a text",
  "slot.asks": "{title}: runs once you ask for it",
  "slot.running": "{title}: running…",
  "slot.failed": "{title}: {message}",
  "slot.open": "Open",
  "slot.show": "Show",
  "slot.again": "Try again",
} as const;

/** Thrown by a run that waits for its caller's answer (MCP's input requests, tool-input.ts): it
 * ends the run, it is not the command's failure. */
export class AnswerAwaited extends Error {}

/** A refusal the runtime's entry answers with its own status (a bad request). */
export class BadRequest extends Error {}

/** Errors that are not a command's failure: they pass through a command as they are. */
const passes = (e: unknown) =>
  e instanceof AuthError || e instanceof BadRequest || e instanceof AnswerAwaited;

/** A registry whose commands are run as above. `workspace` gives the texts (`Texts`) when a
 * failure is told; it is read only then, so it may be made after the registry. */
export class CheckedRegistry extends Registry {
  readonly #workspace: () => Workspace | undefined;
  constructor(workspace: () => Workspace | undefined) {
    super();
    this.#workspace = workspace;
  }

  override addCommand(command: Command): () => void {
    return super.addCommand(checked(command, this.#workspace));
  }
}

/** `command`, run with its input, its result and its failures checked. */
export function checked(command: Command, workspace: () => Workspace | undefined): Command {
  const t = async (namespace: string, key: string, english: string, params?: object) => {
    const texts = workspace()?.get(Texts);
    if (!texts) return fillParams(english, params);
    const translate = await texts.translator(namespace);
    return translate(key, english, params as Record<string, unknown> | undefined);
  };
  const title = async () =>
    t(command.source, `commands.${command.id}`, command.title ?? command.id);
  /** `failure` with its cause, for the person it reaches (`toldOf`); nobody is told of one that a
   * command or a view handles itself. */
  const caused = (failure: CommandFailure, { ref, error }: Pick<Cause, "ref" | "error">) => {
    const told = async (administers: boolean): Promise<FailedCommand> => {
      const reason = failure.code === "internal" && administers ? shownError(error) : undefined;
      const params = { title: await title(), reason, ref };
      const key = "error.internal.told";
      return {
        id: ref,
        command: command.id,
        title: params.title,
        message: reason
          ? await t(RUNTIME_TEXTS, key, RUNTIME_MESSAGES[key], params)
          : failure.message,
        at: Date.now(),
      };
    };
    causes.set(failure, { ref, error, told });
    return failure;
  };
  const internal = async (why: string, error?: unknown) => {
    // one that a nested command ended with is in the log already, under its own reference
    const its = causes.get(error as object) ?? { ref: newRef(), error };
    console.error(`[${command.id}] (${its.ref}) ${why}`, ...(error !== undefined ? [error] : []));
    const message = await t(RUNTIME_TEXTS, "error.internal", RUNTIME_MESSAGES["error.internal"], {
      title: await title(),
      ref: its.ref,
    });
    const data = { ref: its.ref };
    return caused(new CommandFailure(command.id, { code: "internal", message, data }), its);
  };
  const refusedStorage = async (error: StorageError) => {
    const key = `storage.${error.reason}`;
    const english = (RUNTIME_MESSAGES as Record<string, string>)[key] ?? error.message;
    return new CommandFailure(command.id, {
      code: STORAGE_REFUSED,
      message: await t(RUNTIME_TEXTS, key, english),
      data: { reason: error.reason },
    });
  };
  return {
    ...command,
    async run(args, caller, ask, page, at) {
      const refused = await inputFailure(command, args, t);
      if (refused) throw refused;
      let result: unknown;
      try {
        result = await command.run(args, caller, ask, page, at);
      } catch (e) {
        if (passes(e)) throw e;
        const schema =
          e instanceof CommandFailure && e.code !== "internal"
            ? command.errors?.[e.code]
            : undefined;
        if (
          e instanceof CommandFailure &&
          schema &&
          !(await validateAsync(schema, e.data ?? null)).length
        ) {
          const description = typeof schema.description === "string" ? schema.description : e.code;
          throw new CommandFailure(command.id, {
            code: e.code,
            message: await t(command.source, `error.${e.code}`, description, shownData(e.data)),
            data: e.data,
          });
        }
        if (isStorageError(e)) throw caused(await refusedStorage(e), { ref: newRef(), error: e });
        // (a nested command's: told already)
        if (e instanceof CommandFailure && e.code === STORAGE_REFUSED)
          throw caused(
            new CommandFailure(command.id, e.toJSON()),
            causes.get(e) ?? { ref: newRef(), error: e },
          );
        throw await internal(
          e instanceof CommandFailure && e.command !== command.id
            ? `failed: ${e.command} failed with "${e.code}", which it does not declare so:`
            : "failed:",
          e,
        );
      }
      if (command.output) {
        const problems = await validateAsync(command.output, result);
        if (problems.length)
          throw await internal("answered a result that does not fit its output:", problems);
      }
      return result;
    },
  };
}

/** The code of a command that a storage refused (`StorageError`). */
const STORAGE_REFUSED = "storage-refused";

/** What an `internal` failure stands for: its reference in the log, and the error itself. */
interface Cause {
  ref: string;
  error: unknown;
  told(administers: boolean): Promise<FailedCommand>;
}
const causes = new WeakMap<object, Cause>();
const newRef = () => crypto.randomUUID().slice(0, 8);

/** What the person a command's failure reaches is told of it, if it is one their declaration does not
 * foresee; with its reason, for who administers the runtime. */
export const toldOf = async (failure: unknown, administers: boolean) =>
  causes.get(failure as object)?.told(administers);

/** An error as the person who administers the runtime is shown it: its first line, without the
 * host's paths, the addresses' queries and credentials, and what looks like a key. */
export function shownError(error: unknown): string {
  if (!(error instanceof Error)) return "";
  const text = (error.message.slice(0, 1000).split(/[\r\n]/)[0] ?? "")
    .replace(/\b(?!resource:)([a-z][a-z0-9+.-]{0,20}):\/\/([^\s"')]*)/gi, (_, scheme, rest) => {
      const host = String(rest).replace(/^.*@/, "").split(/[/?#]/)[0];
      return `${scheme}://${host}`;
    })
    .replace(
      /((?:bearer|basic|token|password|passwd|secret|key)["']?(?:\s*[=:]\s*|\s+)["']?)[^\s,;"']{6,}/gi,
      "$1…",
    )
    .replace(
      /(^|[\s"'(=:,[])(?!\/\/)(?:[a-z]:)?[\\/](?:[^\s\\/"':)]+[\\/])*([^\s\\/"':)]*)/gi,
      (_, before, name) => `${before}…/${name}`,
    )
    .replace(/[A-Za-z0-9+_-]{24,}={0,2}/g, "…")
    .trim();
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

/** The `invalid-input` failure of `args` against `command`'s input, if they do not fit it. */
export async function inputFailure(
  command: Command,
  args: unknown,
  t: (namespace: string, key: string, english: string, params?: object) => Promise<string>,
): Promise<CommandFailure | undefined> {
  if (!command.input) return undefined;
  const problems = await validateAsync(command.input, args ?? {});
  if (!problems.length) return undefined;
  return new CommandFailure(command.id, {
    code: "invalid-input",
    message: await t(
      RUNTIME_TEXTS,
      "error.invalid-input",
      RUNTIME_MESSAGES["error.invalid-input"],
      {
        problems: problems.map((p) => told(command.input as JsonSchema, p)).join("; "),
      },
    ),
    data: { problems },
  });
}

/** A failure's data as its message shows it: a file's address, or several, as people read it. The answer's `data`
 * keeps the address itself. */
const shownData = (data: unknown) =>
  data && typeof data === "object"
    ? Object.fromEntries(
        Object.entries(data).map(([k, v]) => [
          k,
          typeof v === "string" ? v.split(", ").map(shownPath).join(", ") : v,
        ]),
      )
    : undefined;

/** A problem in words: its property (a path below the arguments) and the `description` of the
 * nearest schema on its way that has one, else the validator's message. */
function told(input: JsonSchema, problem: Problem): string {
  if (problem.at === "/") return problem.message;
  // the names as they were written: a JSON pointer has "~1" for their "/"
  const steps = problem.at
    .split("/")
    .slice(1)
    .map((step) => step.replaceAll("~1", "/").replaceAll("~0", "~"));
  let schema: JsonSchema | undefined = input;
  let description: string | undefined;
  for (const step of steps) {
    schema = /^\d+$/.test(step)
      ? (schema?.items ?? (schema?.prefixItems as JsonSchema[] | undefined)?.[Number(step)])
      : schema?.properties?.[step];
    if (typeof schema?.description === "string") description = schema.description;
  }
  return `${steps.join("/")}: ${description ?? problem.message}`;
}
