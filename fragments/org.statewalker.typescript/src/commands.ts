// The TypeScript fragment's commands: a file's symbols, diagnostics, completions, quick info and
// definitions, each answered by the language service of the file's project as the caller sees it
// (./projects.ts). A definition in another file of the project carries that file's URI.

import { type Ctx, command } from "@statewalker/core.kernel";
import {
  Completions,
  type Definition,
  DefinitionAt,
  Diagnostics,
  type PositionArgs,
  QuickInfoAt,
  Symbols,
} from "./api.js";
import { offsetOf, serviceFor } from "./projects.js";

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

/** The service, the file's path and the position's offset in the file's text. */
async function at(ctx: Ctx, args: PositionArgs) {
  const found = await serviceFor(ctx, String(args.uri ?? ""), text(args.text));
  const source = found.service.file(found.path) ?? "";
  return { ...found, offset: offsetOf(source, args) };
}

export const commands = () => [
  command(Symbols, async (ctx, { uri }) => {
    const { service, path } = await serviceFor(ctx, String(uri ?? ""));
    return { symbols: service.symbols(path) };
  }),
  command(Diagnostics, async (ctx, args) => {
    const { service, path } = await serviceFor(ctx, String(args.uri ?? ""), text(args.text));
    return { diagnostics: service.diagnostics(path) };
  }),
  command(Completions, async (ctx, args) => {
    const { service, path, offset } = await at(ctx, args);
    return service.completions(path, offset);
  }),
  command(QuickInfoAt, async (ctx, args) => {
    const { service, path, offset } = await at(ctx, args);
    const info = service.quickInfo(path, offset);
    return info ? { info } : {};
  }),
  command(DefinitionAt, async (ctx, args) => {
    const { service, path, offset, root } = await at(ctx, args);
    const definitions = service
      .definition(path, offset)
      .map((d): Definition => (d.path ? { ...d, uri: `${root}/${d.path}` } : d));
    return { definitions };
  }),
];
