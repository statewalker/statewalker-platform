// The TypeScript fragment's commands: a file's symbols, diagnostics, completions, quick info and
// definitions, each answered by the language service of the file's project as the caller sees it
// (./projects.ts). A definition in another file of the project carries that file's URI.

import { type Ctx, childUri, command } from "@statewalker/core.sdk";
import {
  Completions,
  type Definition,
  DefinitionAt,
  Diagnostics,
  type PositionArgs,
  QuickInfoAt,
  Symbols,
} from "./api.js";
import { fileFor, offsetOf } from "./projects.js";

/** The file, and the position's offset in its text. */
async function at(ctx: Ctx, args: PositionArgs) {
  const file = await fileFor(ctx, args.uri, args.text);
  return { ...file, offset: offsetOf(file.text ?? "", args) };
}

export const commands = () => [
  command(Symbols, async (ctx, { uri }) => ({
    symbols: await (await fileFor(ctx, uri)).ask("symbols"),
  })),
  command(Diagnostics, async (ctx, { uri, text }) => ({
    diagnostics: await (await fileFor(ctx, uri, text)).ask("diagnostics"),
  })),
  command(Completions, async (ctx, args) => {
    const { ask, offset } = await at(ctx, args);
    return ask("completions", offset);
  }),
  command(QuickInfoAt, async (ctx, args) => {
    const { ask, offset } = await at(ctx, args);
    const info = await ask("quickInfo", offset);
    return info ? { info } : {};
  }),
  command(DefinitionAt, async (ctx, args) => {
    const { ask, offset, root } = await at(ctx, args);
    const definitions = (await ask("definition", offset)).map(
      (d): Definition => (d.path ? { ...d, uri: childUri(root, d.path) } : d),
    );
    return { definitions };
  }),
];
