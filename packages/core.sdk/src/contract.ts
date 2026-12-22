// The contract-test helper (statewalker/statewalker-root#1004): what a fragment's `api.ts` must say
// of each command for agents, MCP and HTTP clients to read its contract without running it (ADR
// fragment-declaration-api): a title, an output, and a description of each input property and of
// each declared error. A fragment's contract test asserts `contractProblems(api)` is empty.

import type { JsonSchema } from "./json-schema.js";
import type { CommandToken } from "./tokens.js";

const isCommand = (v: unknown): v is CommandToken<unknown, unknown, object> =>
  typeof v === "object" && v !== null && (v as { kind?: unknown }).kind === "command";

/** What each command token among `api`'s exports misses, one line each; none when complete. */
export function contractProblems(api: Readonly<Record<string, unknown>>): string[] {
  const problems: string[] = [];
  for (const token of Object.values(api).filter(isCommand)) {
    const at = `command "${token.id}"`;
    if (!token.title) problems.push(`${at} has no title`);
    if (!token.output) problems.push(`${at} has no output`);
    for (const [name, property] of Object.entries(token.input?.properties ?? {}))
      if (!(property as JsonSchema).description)
        problems.push(`${at}: input property "${name}" has no description`);
    for (const [code, schema] of Object.entries(token.errors ?? {}))
      if (!(schema as JsonSchema).description)
        problems.push(`${at}: error "${code}" has no description`);
  }
  return problems;
}
