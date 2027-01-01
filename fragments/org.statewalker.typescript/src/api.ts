// The TypeScript fragment's public contract (statewalker/statewalker-root#860; ADR
// projects-natures-builders-and-history, decision 12: there is no symbol index, the code studio's
// editor gets symbols from its TypeScript language service). Types and tokens only.
//
// Every command takes a file by URI (`resource://<mount>/<path>`) and answers as the caller sees
// the project holding it: the service reads only the files the caller may read, so a hidden file
// is neither answered nor named. A position is an `offset` into the file's text, or a 1-based
// `line` and `column`. `text` is an editor's unsaved text of that file.
//
// In the amended fragment declaration API (ADR fragment-declaration-api, amendment of 2026-12-21;
// statewalker/statewalker-root#1021): each command's title, input, output and errors in the
// core.sdk's schema builders (plain JSON Schema as they are), every key built by `declare(ID)`. It
// imports only core.sdk's declaration and schema API.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.typescript";
const { adapter, command } = declare(ID);

/** Declares the types of a module that the platform gives to code which runs on it, for no project
 * holds that module and no registry has it:
 *
 *   provide(ModuleTypes, { level: "workspace", create: () => ({ package: "@acme/lib", files: () => ({ … }) }) })
 */
export interface ModuleTypesApi {
  /** The package's name, or several. */
  package: string | readonly string[];
  /** The declarations (`.d.ts`) and the package.json of the package `name`, by path. */
  files(name: string): Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>;
}
export const ModuleTypes = adapter<ModuleTypesApi>("module-types");

/** The page component of the TypeScript editor (client/client.ts, on CodeMirror): `text` is bound
 * to the view object's draft field, `uri` names the file. */
export const TYPESCRIPT_EDITOR = "TypeScriptEditor";

export interface TypeScriptEditorProps {
  text: string;
  uri: string;
  /** Another value once the file's base version may have moved. */
  base?: string;
  /** What Rename Symbol asks for, in the interface language. */
  newName?: string;
  /** What its button says. */
  rename?: string;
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
 * or one of TypeScript's libraries or of a package's declarations (`lib`). */
export interface Definition extends Place {
  name: string;
  kind: string;
  path?: string;
  uri?: string;
  lib?: string;
}

/** A place of the project that names a symbol. */
export interface Reference extends Place {
  path: string;
  uri?: string;
  /** Its line, as it is written. */
  text: string;
}

/** A call being typed: what may be called, and the parameter at the position. */
export interface SignatureHelp {
  signatures: {
    label: string;
    documentation?: string;
    /** Each parameter's place in `label`. */
    parameters: { label: [from: number, to: number]; documentation?: string }[];
  }[];
  active: number;
  parameter: number;
}

/** A change of a text: what is between two offsets becomes `text`. */
export interface TextEdit {
  from: number;
  to: number;
  text: string;
}

const Uri = s.string({ description: "The file: resource://<mount>/<path>" });
const Text = s.string({ description: "The file's text as an editor has it, when not yet saved" });
const position = {
  offset: s.optional(s.number({ description: "An offset into the file's text" })),
  line: s.optional(s.number({ description: "A 1-based line (with column, instead of offset)" })),
  column: s.optional(s.number({ description: "A 1-based column on that line" })),
};
const FileInput = { uri: Uri, text: s.optional(Text) };
const PositionInput = { uri: Uri, text: s.optional(Text), ...position };

const PlaceSchema = { offset: s.number(), line: s.number(), column: s.number() };
const SymbolSchema = s.object({
  ...PlaceSchema,
  name: s.string(),
  kind: s.string(),
  endLine: s.number(),
  children: s.optional(
    s.array(s.unknown(), { description: "The declarations inside it, of the same shape" }),
  ),
});

/** The failures every command may answer: the host gives the fragment no TypeScript libraries. */
const errors = {
  "no-libs": s.object(
    {},
    {
      description:
        "TypeScript's libraries are not set up on this host: there is no language service",
    },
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
export const Symbols = command("symbols", {
  title: "Symbols",
  description:
    "Lists the functions, classes and other declarations in a TypeScript or JavaScript file.",
  categories: ["Development"],
  tags: ["code.read"],
  keywords: ["outline", "javascript", "declarations"],
  access: "read",
  expose: ["agent", "mcp"],
  input: { uri: Uri },
  output: s.object({ symbols: s.array(SymbolSchema) }),
  errors,
});

/** A file's errors and warnings: its syntax and its types against the project. */
export const Diagnostics = command("diagnostics", {
  title: "Problems",
  description: "Lists the errors and warnings of a TypeScript or JavaScript file.",
  categories: ["Development"],
  // the Problems view asks each command with the mark about the files open in editors
  tags: ["code.read", "code.problems"],
  keywords: ["errors", "types", "javascript", "check"],
  access: "read",
  expose: ["agent", "mcp"],
  input: FileInput,
  output: s.object({
    diagnostics: s.array(
      s.object({
        from: s.number(),
        to: s.number(),
        line: s.number(),
        column: s.number(),
        endLine: s.number(),
        endColumn: s.number(),
        severity: s.enum(["error", "warning", "info"]),
        code: s.number({ description: "TypeScript's code: 2322 for a type mismatch" }),
        message: s.string(),
      }),
    ),
  }),
  errors,
});

/** What may be typed at a position, and where the word being typed starts (`from`). */
export const Completions = command("completions", {
  title: "Completions",
  categories: ["Development"],
  tags: ["code.read"],
  access: "read",
  input: PositionInput,
  output: s.object({
    from: s.number({ description: "Where the word being typed starts" }),
    entries: s.array(
      s.object({ name: s.string(), kind: s.string(), insert: s.optional(s.string()) }),
    ),
  }),
  errors,
});

/** The symbol at a position: its type and its documentation. */
export const QuickInfoAt = command("quick-info", {
  title: "Quick Info",
  description:
    "Tells the type and the documentation of the name at a place in a TypeScript or JavaScript file.",
  categories: ["Development"],
  tags: ["code.read"],
  keywords: ["type", "hover", "javascript"],
  access: "read",
  expose: ["agent", "mcp"],
  input: PositionInput,
  output: s.object({
    info: s.optional(
      s.object({
        from: s.number(),
        to: s.number(),
        line: s.number(),
        column: s.number(),
        text: s.string({ description: "The symbol and its type, as TypeScript shows them" }),
        documentation: s.optional(s.string()),
      }),
    ),
  }),
  errors,
});

/** Where the symbol at a position is declared. */
export const DefinitionAt = command("definition", {
  title: "Go to Definition",
  description: "Finds where the name at a place in a TypeScript or JavaScript file is declared.",
  categories: ["Development"],
  tags: ["code.read"],
  keywords: ["declaration", "jump", "javascript"],
  access: "read",
  expose: ["agent", "mcp"],
  input: PositionInput,
  output: s.object({
    definitions: s.array(
      s.object({
        ...PlaceSchema,
        name: s.string(),
        kind: s.string(),
        path: s.optional(s.string()),
        uri: s.optional(s.string({ description: "The file, in the project" })),
        lib: s.optional(s.string({ description: "One of TypeScript's libraries" })),
      }),
    ),
  }),
  errors,
});

/** Every place that names the symbol at a position. */
export const ReferencesAt = command("references", {
  title: "Find References",
  description:
    "Lists the places of the project that use the name at a place in a TypeScript or JavaScript file.",
  categories: ["Development"],
  tags: ["code.read"],
  keywords: ["usages", "uses", "callers", "javascript"],
  access: "read",
  expose: ["agent", "mcp"],
  input: PositionInput,
  output: s.object({
    references: s.array(
      s.object({
        ...PlaceSchema,
        path: s.string(),
        uri: s.string({ description: "The file, in the project" }),
        text: s.string({ description: "Its line, as it is written" }),
      }),
    ),
  }),
  errors,
});

const Edits = s.array(s.object({ from: s.number(), to: s.number(), text: s.string() }));

/** Renames the symbol at a position everywhere in the project. With `text` (an editor's unsaved
 * text), that file is left to the editor: `edits` are its changes. */
export const RenameSymbol = command("rename", {
  title: "Rename Symbol",
  description:
    "Renames the name at a place in a TypeScript or JavaScript file, everywhere the project uses it.",
  categories: ["Development"],
  tags: ["code.write"],
  keywords: ["refactor", "variable", "function", "javascript"],
  access: "write",
  expose: ["agent", "mcp"],
  input: {
    ...PositionInput,
    name: s.string({ minLength: 1, maxLength: 200, description: "The new name" }),
  },
  output: s.object({
    files: s.array(s.string(), { description: "The files changed, by their URIs" }),
    edits: s.optional(Edits),
  }),
  errors: {
    ...errors,
    "not-a-name": s.object({ name: s.string() }, { description: '"{name}" is not a name' }),
    "no-rename": s.object({}, { description: "What is there can't be renamed" }),
    changed: s.object(
      { file: s.string() },
      { description: "{file} changed meanwhile, and nothing was renamed: try again" },
    ),
  },
});

/** How a file's text would be laid out: the changes an editor makes. */
export const FormatText = command("format", {
  title: "Format Document",
  categories: ["Development"],
  tags: ["code.read"],
  access: "read",
  input: FileInput,
  output: s.object({ edits: Edits }),
  errors,
});

/** A request of the Language Server Protocol about one file: how an editor that speaks it (the
 * page's, by `commandTransport` of system.files/language-server) works with this service. It keeps
 * nothing between two requests: each brings the text it is about. With `language`, the text is code
 * that stands inside a file of another kind (a block of a note): it is read as a module beside it. ./lsp.ts says which it answers. */
export const LanguageServerRequest = command("lsp", {
  title: "Language Server Request",
  categories: ["Development"],
  tags: ["code.read"],
  access: "read",
  input: {
    ...FileInput,
    method: s.string({ description: "The protocol's method: textDocument/hover" }),
    language: s.optional(
      s.enum(["javascript", "typescript"], {
        description: "What `text` is written in, when it is code inside a file of another kind",
      }),
    ),
    params: s.optional(s.unknown({ description: "The method's parameters" })),
  },
  output: s.object({
    result: s.optional(s.unknown({ description: "The method's result; none for null" })),
  }),
  errors: {
    ...errors,
    "no-method": s.object({ method: s.string() }, { description: "{method} is not answered" }),
  },
});
