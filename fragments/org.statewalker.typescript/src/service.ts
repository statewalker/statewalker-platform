// TypeScript's language service over one project's files, host-free: TypeScript's JavaScript API
// (`typescript-js`, the 6.x line: the native 7.x compiler has no language service to import) over
// an in-memory copy of the files the caller sees, and TypeScript's libraries from the host
// (./libs.ts). Paths are the project's ("src/main.ts"); positions are offsets into a file's text,
// and answers carry 1-based lines and columns as well. The ADR's symbol source: there is no
// symbol index, an editor and an agent get a file's symbols here.
//
// Modules of packages (`import "preact"`) are not resolved: the project's node_modules are not
// read (a follow-up), so a package it cannot see is not reported as an error; a missing file of
// the project is.

import ts from "typescript-js";
import type {
  Completion,
  Definition,
  Diagnostic,
  QuickInfo,
  Reference,
  SymbolInfo,
  TextEdit,
} from "./api.js";

/** Where the libraries are, for TypeScript: a folder no project file can be in. */
const LIB_DIR = "/@typescript/lib/";

/** The files TypeScript reads as code. */
const SOURCE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;

/** How a project compiles when its tsconfig.json says nothing else: a web page's modules. */
const DEFAULTS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  allowJs: true,
  checkJs: false,
  skipLibCheck: true,
  noEmit: true,
  esModuleInterop: true,
  resolveJsonModule: true,
  // a file with no import nor export is a module too, as the builders make it: its names are its own
  moduleDetection: ts.ModuleDetectionKind.Force,
  allowImportingTsExtensions: true,
  isolatedModules: true,
  types: [],
};

/** "Cannot find module", a declaration file missing, a JSX runtime missing: about packages. */
const PACKAGE_CODES = new Set([2307, 2792, 7016, 2875]);

const toAbsolute = (path: string) => `/${path.replace(/^\/+/, "")}`;
const toRelative = (path: string) => path.replace(/^\/+/, "");

/** The compiler options of a project's tsconfig.json text (JSON with comments); the defaults
 * for what it does not set, or for a text that does not parse. Never `noLib`, never emit. */
export function compilerOptionsOf(tsconfig: string | undefined): ts.CompilerOptions {
  if (!tsconfig) return { ...DEFAULTS };
  const { config } = ts.parseConfigFileTextToJson("/tsconfig.json", tsconfig);
  const json = (config as { compilerOptions?: object } | undefined)?.compilerOptions;
  const { options } = ts.convertCompilerOptionsFromJson(json ?? {}, "/");
  return { ...DEFAULTS, ...options, noLib: false, noEmit: true };
}

/** The library files a project's options name ("lib.dom.d.ts"), else its target's default. */
export function libsOf(options: ts.CompilerOptions): string[] {
  return options.lib?.length
    ? options.lib.map((l) => l.split("/").pop() ?? l)
    : [ts.getDefaultLibFileName(options)];
}

const lineAndColumn = (file: ts.SourceFile, offset: number) => {
  const { line, character } = file.getLineAndCharacterOfPosition(offset);
  return { line: line + 1, column: character + 1 };
};

/** Whether the name at `at` stands for a property and its value at once: `{ a }`. */
function isShorthand(file: ts.SourceFile, at: number): boolean {
  const visit = (node: ts.Node): boolean => {
    if (at < node.getStart(file) || at >= node.end) return false;
    if (ts.isShorthandPropertyAssignment(node)) return true;
    if (ts.isBindingElement(node) && !node.propertyName && node.name.getStart(file) === at)
      return true;
    return ts.forEachChild(node, visit) ?? false;
  };
  return visit(file);
}

/** Symbols in the order of the file (TypeScript's tree groups them by kind). */
const inOrder = (symbols: SymbolInfo[]) => symbols.sort((a, b) => a.offset - b.offset);

export interface TypeScriptProject {
  /** Replaces every file: the project's files (paths and texts) as the caller sees them. */
  setFiles(files: ReadonlyMap<string, string>): void;
  /** One file's text (an editor's unsaved text); `undefined` takes it out. */
  setFile(path: string, text: string | undefined): void;
  /** A file's text as the service has it. */
  file(path: string): string | undefined;
  symbols(path: string): SymbolInfo[];
  diagnostics(path: string): Diagnostic[];
  completions(path: string, offset: number): { from: number; entries: Completion[] };
  quickInfo(path: string, offset: number): QuickInfo | undefined;
  definition(path: string, offset: number): Definition[];
  /** Every place of the project that names what is at a position, its declaration too. */
  references(path: string, offset: number): Reference[];
  /** The places a new name goes to, each with what stands around the name there; none when what is at
   * the position can't be renamed. */
  renames(path: string, offset: number): RenamePlace[];
  /** What makes the file's text well laid out. */
  format(path: string): TextEdit[];
}

/** Where a new name goes: in place of `from` to `to` of a file, between `before` and `after`
 * (`{ a }` becomes `{ a: b }`). */
export interface RenamePlace {
  path: string;
  from: number;
  to: number;
  before?: string;
  after?: string;
}

/** At most this many completions in one answer (the best first). */
const MAX_COMPLETIONS = 500;
/** At most this many references in one answer, and this much of each one's line. */
const MAX_REFERENCES = 1000;
const MAX_LINE = 200;

/** A language service over files given to it, on the libraries `libs` (file name -> text). */
export function createTypeScriptProject(libs: ReadonlyMap<string, string>): TypeScriptProject {
  const files = new Map<string, string>();
  const versions = new Map<string, number>();
  let options = compilerOptionsOf(undefined);
  let names: string[] = [];

  const sync = () => {
    options = compilerOptionsOf(files.get("/tsconfig.json"));
    names = [...files.keys()].filter((p) => SOURCE.test(p));
  };
  const put = (path: string, text: string | undefined) => {
    const key = toAbsolute(path);
    if (files.get(key) === text) return;
    if (text === undefined) files.delete(key);
    else files.set(key, text);
    versions.set(key, (versions.get(key) ?? 0) + 1);
  };
  const read = (path: string): string | undefined =>
    path.startsWith(LIB_DIR) ? libs.get(path.slice(LIB_DIR.length)) : files.get(path);

  const host: ts.LanguageServiceHost = {
    getCompilationSettings: () => options,
    getScriptFileNames: () => names,
    getScriptVersion: (path) => String(versions.get(path) ?? 0),
    getScriptSnapshot: (path) => {
      const text = read(path);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => "/",
    getDefaultLibFileName: (o) => LIB_DIR + ts.getDefaultLibFileName(o),
    fileExists: (path) => read(path) !== undefined,
    readFile: (path) => read(path),
    directoryExists: (dir) => {
      const prefix = dir.endsWith("/") ? dir : `${dir}/`;
      if (LIB_DIR.startsWith(prefix) || prefix === LIB_DIR) return true;
      for (const path of files.keys()) if (path.startsWith(prefix)) return true;
      return false;
    },
    getDirectories: () => [],
    useCaseSensitiveFileNames: () => true,
  };
  const service = ts.createLanguageService(host, ts.createDocumentRegistry(true, "/"));

  /** The program's source file of `path`, when the service has it. */
  const sourceOf = (path: string) => {
    const key = toAbsolute(path);
    if (!files.has(key) || !SOURCE.test(key)) return undefined;
    return service.getProgram()?.getSourceFile(key);
  };
  const guard = <T>(fallback: T, run: () => T): T => {
    try {
      return run();
    } catch {
      return fallback;
    }
  };

  const toSymbol = (file: ts.SourceFile, item: ts.NavigationTree): SymbolInfo => {
    const span = item.nameSpan ?? item.spans[0];
    const whole = item.spans[0];
    const start = lineAndColumn(file, span?.start ?? 0);
    const end = lineAndColumn(file, whole ? whole.start + whole.length : 0);
    const children = inOrder((item.childItems ?? []).map((c) => toSymbol(file, c)));
    return {
      name: item.text,
      kind: item.kind,
      offset: span?.start ?? 0,
      ...start,
      endLine: end.line,
      ...(children.length ? { children } : {}),
    };
  };

  /** A diagnostic about a package the service cannot see. */
  const aboutPackage = (file: ts.SourceFile, d: ts.Diagnostic) => {
    if (!PACKAGE_CODES.has(d.code) || d.start === undefined) return false;
    const spec = file.text.slice(d.start, d.start + (d.length ?? 0)).replace(/^["'`]|["'`]$/g, "");
    return !spec.startsWith(".") && !spec.startsWith("/");
  };

  return {
    setFiles(next) {
      const keep = new Set([...next.keys()].map(toAbsolute));
      for (const path of [...files.keys()]) if (!keep.has(path)) put(path, undefined);
      for (const [path, text] of next) put(path, text);
      sync();
    },
    setFile(path, text) {
      put(path, text);
      sync();
    },
    file: (path) => files.get(toAbsolute(path)),
    symbols: (path) =>
      guard([], () => {
        const file = sourceOf(path);
        if (!file) return [];
        return inOrder(
          (service.getNavigationTree(file.fileName).childItems ?? []).map((item) =>
            toSymbol(file, item),
          ),
        );
      }),
    diagnostics: (path) =>
      guard([], () => {
        const file = sourceOf(path);
        if (!file) return [];
        const all = [
          ...service.getSyntacticDiagnostics(file.fileName),
          ...service.getSemanticDiagnostics(file.fileName),
        ];
        return all
          .filter((d) => !aboutPackage(file, d))
          .map((d): Diagnostic => {
            const from = d.start ?? 0;
            const to = from + (d.length ?? 0);
            const start = lineAndColumn(file, from);
            const end = lineAndColumn(file, to);
            return {
              from,
              to,
              ...start,
              endLine: end.line,
              endColumn: end.column,
              severity:
                d.category === ts.DiagnosticCategory.Error
                  ? "error"
                  : d.category === ts.DiagnosticCategory.Warning
                    ? "warning"
                    : "info",
              code: d.code,
              message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
            };
          });
      }),
    completions: (path, offset) =>
      guard({ from: offset, entries: [] }, () => {
        const file = sourceOf(path);
        if (!file) return { from: offset, entries: [] };
        let from = offset;
        while (from > 0 && /[\w$]/.test(file.text[from - 1] ?? "")) from--;
        const found = service.getCompletionsAtPosition(file.fileName, offset, {
          includeCompletionsWithInsertText: true,
        });
        const entries = [...(found?.entries ?? [])]
          .sort((a, b) => (a.sortText < b.sortText ? -1 : a.sortText > b.sortText ? 1 : 0))
          .slice(0, MAX_COMPLETIONS)
          .map(
            (e): Completion => ({
              name: e.name,
              kind: e.kind,
              ...(e.insertText && e.insertText !== e.name ? { insert: e.insertText } : {}),
            }),
          );
        return { from, entries };
      }),
    quickInfo: (path, offset) =>
      guard(undefined, () => {
        const file = sourceOf(path);
        if (!file) return undefined;
        const info = service.getQuickInfoAtPosition(file.fileName, offset);
        if (!info) return undefined;
        const text = ts.displayPartsToString(info.displayParts);
        const documentation = ts.displayPartsToString(info.documentation);
        return {
          from: info.textSpan.start,
          to: info.textSpan.start + info.textSpan.length,
          ...lineAndColumn(file, info.textSpan.start),
          text,
          ...(documentation ? { documentation } : {}),
        };
      }),
    references: (path, offset) =>
      guard([], () => {
        const file = sourceOf(path);
        if (!file) return [];
        const program = service.getProgram();
        return (service.findReferences(file.fileName, offset) ?? [])
          .flatMap((symbol) => symbol.references)
          .flatMap((r): Reference[] => {
            const target = program?.getSourceFile(r.fileName);
            if (!target || r.fileName.startsWith(LIB_DIR)) return [];
            const place = lineAndColumn(target, r.textSpan.start);
            const start = target.getPositionOfLineAndCharacter(place.line - 1, 0);
            const text = target.text.slice(start).split(/\r?\n/, 1)[0] ?? "";
            return [
              {
                path: toRelative(r.fileName),
                offset: r.textSpan.start,
                ...place,
                text: text.trim().slice(0, MAX_LINE),
              },
            ];
          })
          .slice(0, MAX_REFERENCES);
      }),
    renames: (path, offset) =>
      guard([], () => {
        const file = sourceOf(path);
        if (!file) return [];
        if (!service.getRenameInfo(file.fileName, offset, {}).canRename) return [];
        const found = (aliases: boolean) =>
          service.findRenameLocations(file.fileName, offset, false, false, {
            providePrefixAndSuffixTextForRename: aliases,
          }) ?? [];
        // everywhere, through the imports; but `{ a }` keeps its property: `{ a: b }`
        const kept = new Map(found(true).map((p) => [`${p.fileName}:${p.textSpan.start}`, p]));
        const places = found(false).map((p) => {
          const target = service.getProgram()?.getSourceFile(p.fileName);
          const { start, length } = p.textSpan;
          if (!target || !isShorthand(target, start)) return p;
          // (another file's, reached through its import alone: the value's name, too)
          const { prefixText = undefined, suffixText = undefined } = kept.get(
            `${p.fileName}:${start}`,
          ) ?? {
            prefixText: `${target.text.slice(start, start + length)}: `,
          };
          return { ...p, prefixText, suffixText };
        });
        // a library's name is not the project's to change
        if (places.some((p) => p.fileName.startsWith(LIB_DIR))) return [];
        return places.map((p) => ({
          path: toRelative(p.fileName),
          from: p.textSpan.start,
          to: p.textSpan.start + p.textSpan.length,
          ...(p.prefixText ? { before: p.prefixText } : {}),
          ...(p.suffixText ? { after: p.suffixText } : {}),
        }));
      }),
    format: (path) =>
      guard([], () => {
        const file = sourceOf(path);
        if (!file) return [];
        // indented as the file is
        const indent = /^(\t| {2,8})\S/m.exec(file.text)?.[1] ?? "  ";
        const size = indent === "\t" ? 4 : indent.length;
        return service
          .getFormattingEditsForDocument(file.fileName, {
            ...ts.getDefaultFormatCodeSettings("\n"),
            indentSize: size,
            tabSize: size,
            convertTabsToSpaces: indent !== "\t",
          })
          .map((c) => ({ from: c.span.start, to: c.span.start + c.span.length, text: c.newText }));
      }),
    definition: (path, offset) =>
      guard([], () => {
        const file = sourceOf(path);
        if (!file) return [];
        const program = service.getProgram();
        return (service.getDefinitionAtPosition(file.fileName, offset) ?? []).map(
          (d): Definition => {
            const target = program?.getSourceFile(d.fileName);
            const at = target ? lineAndColumn(target, d.textSpan.start) : { line: 1, column: 1 };
            const base = { name: d.name, kind: d.kind, offset: d.textSpan.start, ...at };
            return d.fileName.startsWith(LIB_DIR)
              ? { ...base, lib: d.fileName.slice(LIB_DIR.length) }
              : { ...base, path: toRelative(d.fileName) };
          },
        );
      }),
  };
}
