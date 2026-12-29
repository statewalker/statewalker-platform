// The TypeScript fragment's commands: a file's symbols, diagnostics, completions, quick info and
// definitions, each answered by the language service of the file's project as the caller sees it
// (./projects.ts). A definition in another file of the project carries that file's URI.

import { Access, type Ctx, childUri, command, fail } from "@statewalker/core.sdk";
import { FileContent } from "@statewalker/system.files/api";
import {
  Completions,
  type Definition,
  DefinitionAt,
  Diagnostics,
  FormatText,
  type PositionArgs,
  QuickInfoAt,
  ReferencesAt,
  RenameSymbol,
  Symbols,
  type TextEdit,
} from "./api.js";
import { fileFor, offsetOf } from "./projects.js";

/** The file, and the position's offset in its text. */
async function at(ctx: Ctx, args: PositionArgs) {
  const file = await fileFor(ctx, args.uri, args.text);
  return { ...file, offset: offsetOf(file.text ?? "", args) };
}

/** `text` with `edits` made. */
export const edited = (text: string, edits: readonly TextEdit[]): string =>
  [...edits]
    .sort((a, b) => b.from - a.from)
    .reduce((all, e) => all.slice(0, e.from) + e.text + all.slice(e.to), text);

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
  command(ReferencesAt, async (ctx, args) => {
    const { ask, offset, root } = await at(ctx, args);
    const references = await ask("references", offset);
    return { references: references.map((r) => ({ ...r, uri: childUri(root, r.path) })) };
  }),
  command(RenameSymbol, async (ctx, args) => {
    const { name, uri } = args;
    if (!/^[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u.test(name))
      return fail(RenameSymbol, "not-a-name", { name });
    const file = await at(ctx, args);
    const places = await file.ask("renames", file.offset);
    if (!places.length) return fail(RenameSymbol, "no-rename", {});
    const byFile = new Map<string, TextEdit[]>();
    for (const { path, from, to, before = "", after = "" } of places) {
      const at = path === file.path ? uri : childUri(file.root, path);
      byFile.set(at, [...(byFile.get(at) ?? []), { from, to, text: before + name + after }]);
    }
    // every file may be written, or none is
    if (ctx.caller)
      for (const at of byFile.keys()) ctx.get(Access).assert(at, "write", { caller: ctx.caller });
    const files = [...byFile.keys()];
    const edits = args.text === undefined ? undefined : byFile.get(uri);
    if (args.text !== undefined) byFile.delete(uri);
    // the texts as they are now, all read before any is written: in one that changed since the
    // service read it, the name is elsewhere
    const written = await Promise.all(
      [...byFile].map(async ([at, changes]) => {
        const content = ctx.workspace.resource(at).require(FileContent);
        const text = (await content.text()) ?? "";
        const names = new Set(changes.map((c) => text.slice(c.from, c.to)));
        if (names.size > 1) throw new Error(`${at} changed meanwhile: rename again`);
        return () => content.write(edited(text, changes));
      }),
    );
    for (const write of written) await write();
    return { files, ...(edits ? { edits } : {}) };
  }),
  command(FormatText, async (ctx, { uri, text }) => ({
    edits: await (await fileFor(ctx, uri, text)).ask("format"),
  })),
];
