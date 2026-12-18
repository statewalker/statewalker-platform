// The TypeScript fragment's public contract (statewalker/statewalker-root#860; ADR
// projects-natures-builders-and-history, decision 12: there is no symbol index, the code studio's
// editor gets symbols from its TypeScript language service). Types and tokens only.
//
// Every command takes a file by URI (`resource://<mount>/<path>`) and answers as the caller sees
// the project holding it: the service reads only the files the caller may read, so a hidden file
// is neither answered nor named. A position is an `offset` into the file's text, or a 1-based
// `line` and `column`. `text` is an editor's unsaved text of that file.

import { commandToken, type JsonSchema } from "@statewalker/core.kernel";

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

const object = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

const uri: JsonSchema = {
  type: "string",
  description: "The file: resource://<mount>/<path>",
};
const text: JsonSchema = {
  type: "string",
  description: "The file's text as an editor has it, when not yet saved",
};
const position: Record<string, JsonSchema> = {
  offset: { type: "number", description: "An offset into the file's text" },
  line: { type: "number", description: "A 1-based line (with column, instead of offset)" },
  column: { type: "number", description: "A 1-based column on that line" },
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
export const Symbols = commandToken<{ uri: string }, { symbols: SymbolInfo[] }>(`${ID}/symbols`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({ uri }, ["uri"]),
});

/** A file's errors and warnings: its syntax and its types against the project. */
export const Diagnostics = commandToken<FileArgs, { diagnostics: Diagnostic[] }>(
  `${ID}/diagnostics`,
  { access: "read", expose: ["agent", "mcp"], input: object({ uri, text }, ["uri"]) },
);

/** What may be typed at a position, and where the word being typed starts (`from`). */
export const Completions = commandToken<PositionArgs, { from: number; entries: Completion[] }>(
  `${ID}/completions`,
  { access: "read", input: object({ uri, text, ...position }, ["uri"]) },
);

/** The symbol at a position: its type and its documentation. */
export const QuickInfoAt = commandToken<PositionArgs, { info?: QuickInfo }>(`${ID}/quick-info`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({ uri, text, ...position }, ["uri"]),
});

/** Where the symbol at a position is declared. */
export const DefinitionAt = commandToken<PositionArgs, { definitions: Definition[] }>(
  `${ID}/definition`,
  { access: "read", expose: ["agent", "mcp"], input: object({ uri, text, ...position }, ["uri"]) },
);
