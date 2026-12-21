// The TypeScript fragment's public contract (statewalker/statewalker-root#860; ADR
// projects-natures-builders-and-history, decision 12: there is no symbol index, the code studio's
// editor gets symbols from its TypeScript language service). Types and tokens only.
//
// Every command takes a file by URI (`resource://<mount>/<path>`) and answers as the caller sees
// the project holding it: the service reads only the files the caller may read, so a hidden file
// is neither answered nor named. A position is an `offset` into the file's text, or a 1-based
// `line` and `column`. `text` is an editor's unsaved text of that file.
//
// In the fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1010):
// each command's title, input, output and errors in Valibot, plain JSON Schema at run time. It
// imports only the kernel's declaration API and the schema library.

import { commandToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "org.statewalker.typescript";

/** The page component of the TypeScript editor (client/client.ts, on CodeMirror): `text` is bound
 * to the view object's draft field, `uri` names the file. */
export const TYPESCRIPT_EDITOR = "TypeScriptEditor";

export interface TypeScriptEditorProps {
  text: string;
  uri: string;
}

/** Where something is in a file: an offset, and its 1-based line and column. */
export interface Place {
  offset: number;
  line: number;
  column: number;
}

/** A declaration of a file (its outline), with those inside it. */
export interface SymbolInfo extends Place {
  name: string;
  /** TypeScript's kind: "function", "class", "interface", "method", "property", "const", … */
  kind: string;
  /** The last line of the declaration. */
  endLine: number;
  children?: SymbolInfo[];
}

export interface Diagnostic {
  from: number;
  to: number;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  severity: "error" | "warning" | "info";
  /** TypeScript's code: 2322 for "Type … is not assignable to type …". */
  code: number;
  message: string;
}

export interface Completion {
  name: string;
  kind: string;
  /** What to insert, when not the name. */
  insert?: string;
}

export interface QuickInfo {
  from: number;
  to: number;
  line: number;
  column: number;
  /** The symbol and its type, as TypeScript shows them. */
  text: string;
  documentation?: string;
}

/** Where a symbol is declared: a file of the project (`path`, and `uri` in a command's answer),
 * or one of TypeScript's libraries (`lib`). */
export interface Definition extends Place {
  name: string;
  kind: string;
  path?: string;
  uri?: string;
  lib?: string;
}

const Uri = v.pipe(v.string(), v.description("The file: resource://<mount>/<path>"));
const Text = v.pipe(
  v.string(),
  v.description("The file's text as an editor has it, when not yet saved"),
);
const position = {
  offset: v.optional(v.pipe(v.number(), v.description("An offset into the file's text"))),
  line: v.optional(
    v.pipe(v.number(), v.description("A 1-based line (with column, instead of offset)")),
  ),
  column: v.optional(v.pipe(v.number(), v.description("A 1-based column on that line"))),
};
const FileInput = v.strictObject({ uri: Uri, text: v.optional(Text) });
const PositionInput = v.strictObject({ uri: Uri, text: v.optional(Text), ...position });

const PlaceSchema = { offset: v.number(), line: v.number(), column: v.number() };
const SymbolSchema = v.object({
  ...PlaceSchema,
  name: v.string(),
  kind: v.string(),
  endLine: v.number(),
  children: v.optional(
    v.pipe(v.array(v.unknown()), v.description("The declarations inside it, of the same shape")),
  ),
});

/** The failures every command may answer: the host gives the fragment no TypeScript libraries. */
const errors = {
  "no-libs": json(
    v.pipe(
      v.object({}),
      v.description(
        "TypeScript's libraries are not set up on this host: there is no language service",
      ),
    ),
  ),
};

export interface FileArgs {
  uri: string;
  text?: string;
}
export interface PositionArgs extends FileArgs {
  offset?: number;
  line?: number;
  column?: number;
}

/** A file's declarations, nested: its outline, for people, editors, agents and MCP. */
export const Symbols = commandToken(`${ID}/symbols`, {
  title: "Symbols",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ uri: Uri })),
  output: json(v.object({ symbols: v.array(SymbolSchema) })),
  errors,
});

/** A file's errors and warnings: its syntax and its types against the project. */
export const Diagnostics = commandToken(`${ID}/diagnostics`, {
  title: "Problems",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(FileInput),
  output: json(
    v.object({
      diagnostics: v.array(
        v.object({
          from: v.number(),
          to: v.number(),
          line: v.number(),
          column: v.number(),
          endLine: v.number(),
          endColumn: v.number(),
          severity: v.picklist(["error", "warning", "info"]),
          code: v.pipe(v.number(), v.description("TypeScript's code: 2322 for a type mismatch")),
          message: v.string(),
        }),
      ),
    }),
  ),
  errors,
});

/** What may be typed at a position, and where the word being typed starts (`from`). */
export const Completions = commandToken(`${ID}/completions`, {
  title: "Completions",
  access: "read",
  input: json(PositionInput),
  output: json(
    v.object({
      from: v.pipe(v.number(), v.description("Where the word being typed starts")),
      entries: v.array(
        v.object({ name: v.string(), kind: v.string(), insert: v.optional(v.string()) }),
      ),
    }),
  ),
  errors,
});

/** The symbol at a position: its type and its documentation. */
export const QuickInfoAt = commandToken(`${ID}/quick-info`, {
  title: "Quick Info",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(PositionInput),
  output: json(
    v.object({
      info: v.optional(
        v.object({
          from: v.number(),
          to: v.number(),
          line: v.number(),
          column: v.number(),
          text: v.pipe(
            v.string(),
            v.description("The symbol and its type, as TypeScript shows them"),
          ),
          documentation: v.optional(v.string()),
        }),
      ),
    }),
  ),
  errors,
});

/** Where the symbol at a position is declared. */
export const DefinitionAt = commandToken(`${ID}/definition`, {
  title: "Go to Definition",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(PositionInput),
  output: json(
    v.object({
      definitions: v.array(
        v.object({
          ...PlaceSchema,
          name: v.string(),
          kind: v.string(),
          path: v.optional(v.string()),
          uri: v.optional(v.pipe(v.string(), v.description("The file, in the project"))),
          lib: v.optional(v.pipe(v.string(), v.description("One of TypeScript's libraries"))),
        }),
      ),
    }),
  ),
  errors,
});
