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
//   3. anything else is `internal`: the runtime's `error.internal` text, the details in the log;
//   4. its result is checked against `output`: a mismatch is `internal`, logged;
//   5. a nested command's failure keeps its code only if this command declares it with a schema
//      its data fits; otherwise it is `internal`.
//
// The validator runs here, in the runtime, where commands and adapters run: server parts carry
// none. A refusal (`AuthError`, a bad request) is not a failure of the command and passes as it
// is. A command of the old declaration API (its token declares neither `output` nor `errors`)
// keeps its own thrown errors until its fragment migrates (statewalker/statewalker-root#1014
// removes that form, and this exception with it).

import {
  type Command,
  CommandFailure,
  fillParams,
  type JsonSchema,
  type Problem,
  Registry,
  Texts,
  validate,
  type Workspace,
} from "@statewalker/core.kernel";
import { installValidator } from "@statewalker/core.kernel/schema";
import { AuthError } from "./access/index.js";

// The kernel schemas' Standard Schema `validate` checks with the kernel's validator, installed
// here, where the runtime checks commands (research 08; ADR fragment-declaration-api, point 9):
// a server part's Worker does not bundle this module, so it carries no validator.
installValidator(validate);

/** The namespace of the runtime's own texts. */
export const RUNTIME_TEXTS = "runtime";

/** The runtime's own texts, in English (the runtime's l10n; other languages come as packs of
 * namespace `runtime`). */
export const RUNTIME_MESSAGES = {
  "error.invalid-input": "Invalid arguments: {problems}",
  "error.internal": "Something went wrong",
} as const;

/** Thrown by a run that waits for its caller's answer (MCP's input requests, tool-input.ts): it
 * ends the run, it is not the command's failure. */
export class AnswerAwaited extends Error {}

/** A refusal the runtime's entry answers with its own status (a bad request). */
export class BadRequest extends Error {}

/** Errors that are not a command's failure: they pass through a command as they are. */
const passes = (e: unknown) =>
  e instanceof AuthError || e instanceof BadRequest || e instanceof AnswerAwaited;

/** Whether a command declares a contract (the declaration API's tokens): its undeclared throws are
 * then `internal`. */
const declaresContract = (c: Command) => c.output !== undefined || c.errors !== undefined;

/** A registry whose commands are run as above. `workspace` gives the texts (`Texts`) when a
 * failure is told; it is read only then, so it may be made after the registry. */
export class CheckedRegistry extends Registry {
  readonly #workspace: () => Workspace | undefined;
  constructor(workspace: () => Workspace | undefined) {
    super();
    this.#workspace = workspace;
  }

  override addCommand(command: Command): void {
    super.addCommand(checked(command, this.#workspace));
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
  const internal = async (why: string, error?: unknown) => {
    console.error(`[${command.id}] ${why}`, ...(error !== undefined ? [error] : []));
    return new CommandFailure(command.id, {
      code: "internal",
      message: await t(RUNTIME_TEXTS, "error.internal", RUNTIME_MESSAGES["error.internal"]),
    });
  };
  return {
    ...command,
    async run(args, caller, ask) {
      const refused = await inputFailure(command, args, t);
      if (refused) throw refused;
      let result: unknown;
      try {
        result = await command.run(args, caller, ask);
      } catch (e) {
        if (passes(e) || !declaresContract(command)) throw e;
        const schema =
          e instanceof CommandFailure && e.code !== "internal"
            ? command.errors?.[e.code]
            : undefined;
        if (e instanceof CommandFailure && schema && !validate(schema, e.data ?? null).length) {
          const description = typeof schema.description === "string" ? schema.description : e.code;
          throw new CommandFailure(command.id, {
            code: e.code,
            message: await t(command.source, `error.${e.code}`, description, e.data as object),
            data: e.data,
          });
        }
        throw await internal(
          e instanceof CommandFailure && e.command !== command.id
            ? `failed: ${e.command} failed with "${e.code}", which it does not declare so:`
            : "failed:",
          e,
        );
      }
      if (command.output) {
        const problems = validate(command.output, result);
        if (problems.length)
          throw await internal("answered a result that does not fit its output:", problems);
      }
      return result;
    },
  };
}

/** The `invalid-input` failure of `args` against `command`'s input, if they do not fit it. */
export async function inputFailure(
  command: Command,
  args: unknown,
  t: (namespace: string, key: string, english: string, params?: object) => Promise<string>,
): Promise<CommandFailure | undefined> {
  if (!command.input) return undefined;
  const problems = validate(command.input, args ?? {});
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

/** A problem in words: its property (a path below the arguments) and the `description` of the
 * nearest schema on its way that has one, else the validator's message. */
function told(input: JsonSchema, problem: Problem): string {
  if (problem.at === "/") return problem.message;
  const steps = problem.at.split("/").slice(1);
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
