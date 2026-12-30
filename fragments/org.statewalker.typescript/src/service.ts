// TypeScript's language service over one project's files, host-free: TypeScript's JavaScript API
// (`typescript-js`, the 6.x line: the native 7.x compiler has no language service to import) over
// an in-memory copy of the files the caller sees, and TypeScript's libraries from the host
// (./libs.ts). Paths are the project's ("src/main.ts"); positions are offsets into a file's text,
// and answers carry 1-based lines and columns as well. The ADR's symbol source: there is no
// symbol index, an editor and an agent get a file's symbols here.
//
// A package's module (`import "preact"`) is resolved by TypeScript's own rules, in `/node_modules/`:
// the project's own packages, which come as its files do, and those given by `setPackages`. What it
// has no types for it names (`missing`), and does not report as an error, unless there is no such
// package; a missing file of the project is one.

import ts from "typescript-js";
import type {
  Completion,
  Definition,
  Diagnostic,
  QuickInfo,
  Reference,
  SignatureHelp,
  SymbolInfo,
  TextEdit,
} from "./api.js";
import type { Package } from "./packages.js";
import { type Asked, askedBy, BUILTIN, packageOf, rangeIn, typesOf } from "./specifiers.js";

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

/** "Cannot find module", and the same with a hint about the options. */
const NO_MODULE = 2307;
const NO_MODULE_HERE = 2792;
/** The same of an import for its side effects: `import "x"`. */
const NO_SIDE_EFFECT = 2882;
/** "Cannot find name", of what Node's types declare: a module of Node's, when an import names it. */
const NO_NODE = 2591;
/** "Cannot find module", a declaration file missing, a JSX runtime missing: about packages. */
const PACKAGE_CODES = new Set([NO_MODULE, NO_MODULE_HERE, NO_SIDE_EFFECT, 7016, 2875]);

/** Where packages are. */
const PACKAGES = "/node_modules/";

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

/** A package given, and the version it was asked at. */
export type Given = Asked & { got: Package };

export interface TypeScriptProject {
  /** Replaces every file: the project's files (paths and texts) as the caller sees them. */
  setFiles(files: ReadonlyMap<string, string>): void;
  /** One file's text (an editor's unsaved text); `undefined` takes it out. */
  setFile(path: string, text: string | undefined): void;
  /** A file's text as the service has it. */
  file(path: string): string | undefined;
  /** The packages given beside the files, by name, each with the version it was asked at. */
  setPackages(packages: ReadonlyMap<string, Given>): void;
  /** The packages the program imports and has no types of, or was given at a version it asks for no
   * more, as far as it is known: with those here, it may import more. */
  missing(): Asked[];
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
  /** The call around a position, for help with its parameters. */
  signatures(path: string, offset: number): SignatureHelp | undefined;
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
  let packages: ReadonlyMap<string, Given> = new Map();
  /** The given packages' files, by path. */
  let given = new Map<string, string>();
  let folders = new Set<string>();
  let resolutions: ts.ModuleResolutionCache;
  /** What each file imports that is not here. */
  const lacking = new Map<string, Asked[]>();

  const sync = () => {
    options = compilerOptionsOf(files.get("/tsconfig.json"));
    // Node's own modules are declared by its types, which nothing names
    if (has("@types/node")) options.types = [...new Set([...(options.types ?? []), "node"])];
    names = [...files.keys()].filter((p) => SOURCE.test(p) && !p.startsWith(PACKAGES));
    folders = new Set(["/", LIB_DIR.slice(0, -1), "/@typescript"]);
    for (const path of [...files.keys(), ...given.keys()])
      for (let at = path.lastIndexOf("/"); at > 0; at = path.lastIndexOf("/", at - 1)) {
        const folder = path.slice(0, at);
        if (folders.has(folder)) break;
        folders.add(folder);
      }
    resolutions = ts.createModuleResolutionCache("/", (p) => p, options);
  };
  const has = (name: string) => read(`${PACKAGES}${name}/package.json`) !== undefined;
  const put = (path: string, text: string | undefined) => {
    const key = toAbsolute(path);
    if (files.get(key) === text) return;
    if (text === undefined) files.delete(key);
    else files.set(key, text);
    versions.set(key, (versions.get(key) ?? 0) + 1);
  };
  const read = (path: string): string | undefined =>
    path.startsWith(LIB_DIR)
      ? libs.get(path.slice(LIB_DIR.length))
      : (files.get(path) ?? given.get(path));

  /** The version a file of the program asks a package at: the project's package.json says, then
   * the importing package's own. */
  const rangeOf = (name: string, from: string): string | undefined => {
    const inside = from.startsWith(PACKAGES)
      ? `${PACKAGES}${packageOf(from.slice(PACKAGES.length))}/package.json`
      : undefined;
    for (let folder = inside ? "" : from; ; ) {
      folder = folder.slice(0, Math.max(0, folder.lastIndexOf("/")));
      const range = rangeIn(files.get(`${folder}/package.json`), name);
      if (range !== undefined) return range;
      if (!folder) break;
    }
    return inside && rangeIn(read(inside), name);
  };

  /** The package to get so that `asked`, imported by `from` and not resolved, may be; none when
   * nothing would help. */
  const lack = (asked: Asked, from: string): Asked | undefined => {
    const { name } = asked;
    const known = (n: string) => has(n) || packages.has(n);
    const at = (n: string, range = rangeOf(n, from)) =>
      range === "" ? undefined : { name: n, range };
    if (!known(name)) return at(name, asked.range);
    // it is here with no types of its own: those of DefinitelyTyped, at its major version
    if (!has(name) || name.startsWith("@types/") || declares(name)) return undefined;
    const types = typesOf(name);
    if (known(types)) return undefined;
    const major = /"version"\s*:\s*"(\d+)\./.exec(
      read(`${PACKAGES}${name}/package.json`) ?? "",
    )?.[1];
    return at(types, rangeOf(types, from) ?? major);
  };
  /** Whether a package here has types of its own. */
  const declares = (name: string) => {
    const prefix = `${PACKAGES}${name}/`;
    const own = (p: string) => p.startsWith(prefix) && SOURCE.test(p);
    return [...given.keys()].some(own) || [...files.keys()].some(own);
  };
  const isPackage = (path: string) => path.startsWith(PACKAGES);
  /** Whether a package here has the module `path` of it ("" for the package's own), by its `exports`
   * or among its files, though it has no types of it. The project's own packages are not known to
   * lack one: only their declarations are read. */
  const offers = (name: string, path: string): boolean => {
    const got = files.has(`${PACKAGES}${name}/package.json`) ? undefined : packages.get(name)?.got;
    if (!path || got?.state !== "here") return true;
    if (["", ".js", ".mjs", ".cjs", ".json", "/index.js"].some((end) => got.others.has(path + end)))
      return true;
    try {
      const { exports } = JSON.parse(read(`${PACKAGES}${name}/package.json`) ?? "{}");
      return Object.entries(exports ?? {}).some(([key, target]) => {
        const [before = "", after] = key.split("*");
        const at = `./${path}`;
        if (target === null) return false;
        return after === undefined ? key === at : at.startsWith(before) && at.endsWith(after);
      });
    } catch {
      return true;
    }
  };
  /** What each file of the project imports, by its source file as it was parsed. */
  const imported = new WeakMap<ts.SourceFile, Asked[]>();
  const importsOf = (file: ts.SourceFile): Asked[] => {
    const known = imported.get(file);
    if (known) return known;
    // (TypeScript's own list of them, not in its declarations; the version is pinned)
    const { imports = [] } = file as { imports?: readonly ts.StringLiteralLike[] };
    const asked = imports.flatMap(({ text }) => askedBy(text) ?? []);
    imported.set(file, asked);
    return asked;
  };
  /** The packages given at a version no file of the project asks for now, though some asks for
   * another. */
  const moved = (program: ts.Program): Asked[] => {
    const asks = new Map<string, Asked[]>();
    for (const name of names) {
      const file = program.getSourceFile(name);
      for (const asked of file ? importsOf(file) : [])
        if (packages.has(asked.name) && !files.has(`${PACKAGES}${asked.name}/package.json`))
          asks.set(asked.name, [
            ...(asks.get(asked.name) ?? []),
            { name: asked.name, range: asked.range ?? rangeOf(asked.name, name) },
          ]);
    }
    return [...asks.values()].flatMap((all) => {
      const [first] = all;
      if (!first || first.range === "") return [];
      return all.some(({ name, range }) => packages.get(name)?.range === range) ? [] : [first];
    });
  };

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
    directoryExists: (dir) => folders.has(dir.replace(/(?<=.)\/$/, "")),
    getDirectories: () => [],
    useCaseSensitiveFileNames: () => true,
    resolveModuleNameLiterals: (literals, from, redirected, options, file, reused) => {
      const lacks = reused?.length ? [...(lacking.get(from) ?? [])] : [];
      const resolved = literals.map((literal) => {
        const asked = askedBy(literal.text);
        const found = ts.resolveModuleName(
          asked?.as ?? literal.text,
          from,
          options,
          host,
          resolutions,
          redirected,
          ts.getModeForUsageLocation(file, literal, options),
        );
        // TypeScript asks the JSX runtime for every file: it counts for those with JSX
        const implied = literal.pos < 0 && !/<\/|\/>/.test(file.text);
        if (!found.resolvedModule && !implied) {
          const node = BUILTIN.test(literal.text) && !isPackage(from);
          const wanted = lack(asked ?? { name: node ? "@types/node" : "" }, from);
          if (wanted?.name) lacks.push(wanted);
        }
        return found;
      });
      lacking.set(from, lacks);
      return resolved;
    },
    // what the project's tsconfig.json names in `types`
    resolveTypeReferenceDirectiveReferences: (references, from, redirected, options, file) => {
      const lacks: Asked[] = [];
      const resolved = references.map((reference) => {
        const name = typeof reference === "string" ? reference : reference.fileName;
        const mode = ts.getModeForFileReference(
          reference as ts.FileReference | string,
          file?.impliedNodeFormat,
        );
        const found = ts.resolveTypeReferenceDirective(
          name,
          from,
          options,
          host,
          redirected,
          undefined,
          mode,
        );
        const asked = askedBy(name);
        if (!found.resolvedTypeReferenceDirective && !file && asked) {
          const of = asked.as === asked.name ? typesOf(asked.name) : asked.name;
          const wanted = lack(
            { ...asked, name: asked.name.startsWith("@") ? asked.name : of },
            from,
          );
          if (wanted) lacks.push(wanted);
        }
        return found;
      });
      if (!file) lacking.set(from, lacks);
      return resolved;
    },
  };
  const registry = ts.createDocumentRegistry(true, "/");
  let service = ts.createLanguageService(host, registry);
  sync();

  /** A new service over the texts parsed before: one that has a program keeps what it did not
   * resolve, though it may be here now. */
  const renew = () => {
    const old = service;
    lacking.clear();
    sync();
    service = ts.createLanguageService(host, registry);
    service.getProgram();
    old.dispose();
  };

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

  /** What is said about a package's module that was not found: an error when there is no such
   * package or module, a notice when its types are too many, else nothing (its types are not here,
   * or it has none). */
  const aboutPackage = (file: ts.SourceFile, d: ts.Diagnostic): ts.Diagnostic[] => {
    if (d.start === undefined) return [d];
    const at = file.text.slice(d.start, d.start + (d.length ?? 0));
    const spec = at.replace(/^["'`]|["'`]$/g, "");
    if (d.code === NO_NODE && at !== spec && BUILTIN.test(spec)) return [];
    if (!PACKAGE_CODES.has(d.code)) return [d];
    if (spec.startsWith(".") || spec.startsWith("/")) return [d];
    const missed = [NO_MODULE, NO_MODULE_HERE, NO_SIDE_EFFECT].includes(d.code);
    const asked = missed ? askedBy(spec) : undefined;
    if (!asked) return [];
    const { name } = asked;
    if (has(name)) return offers(name, asked.as.slice(name.length + 1)) ? [] : [d];
    const state = packages.get(name)?.got.state;
    if (state === "too-large") {
      const messageText = `The types of '${name}' are not loaded: they are too large.`;
      return [{ ...d, category: ts.DiagnosticCategory.Message, messageText }];
    }
    // one the project lists comes from elsewhere, a registry of its own say
    return state === "absent" && rangeOf(name, file.fileName) === undefined ? [d] : [];
  };

  return {
    setFiles(next) {
      const keep = new Set([...next.keys()].map(toAbsolute));
      // a package that comes or goes, or a package.json, moves what imports resolve to
      let moved = false;
      let changed = false;
      const set = (path: string, text: string | undefined) => {
        if (files.get(path) === text) return;
        changed = true;
        moved ||= isPackage(path) || path.endsWith("/package.json");
        put(path, text);
      };
      for (const path of [...files.keys()]) if (!keep.has(path)) set(path, undefined);
      for (const [path, text] of next) set(toAbsolute(path), text);
      if (moved) renew();
      else if (changed) sync();
    },
    setPackages(next) {
      if (next.size === packages.size && [...next].every(([n, p]) => packages.get(n) === p)) return;
      packages = new Map(next);
      const before = given;
      given = new Map();
      for (const [name, { got }] of packages)
        if (got.state === "here")
          for (const [path, text] of got.files) given.set(`${PACKAGES}${name}/${path}`, text);
      for (const [path, text] of [...before, ...given])
        if (before.get(path) !== given.get(path) || text !== given.get(path))
          versions.set(path, (versions.get(path) ?? 0) + 1);
      renew();
    },
    missing: () => {
      const program = service.getProgram();
      const all = new Map<string, Asked>();
      for (const asked of program ? moved(program) : []) all.set(asked.name, asked);
      // the project's files first: a package is there at their version
      const lacks = [...lacking].sort(([a], [b]) => Number(isPackage(a)) - Number(isPackage(b)));
      for (const [from, asks] of lacks) {
        const typed = from.endsWith("__inferred type names__.ts");
        if (!typed && !program?.getSourceFile(from)) continue;
        for (const asked of asks)
          if (!has(asked.name) && !packages.has(asked.name) && !all.has(asked.name))
            all.set(asked.name, asked);
      }
      return [...all.values()];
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
          .flatMap((d) => aboutPackage(file, d))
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
            if (!target || r.fileName.startsWith(LIB_DIR) || isPackage(r.fileName)) return [];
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
        // a library's or a package's name is not the project's to change
        if (places.some((p) => p.fileName.startsWith(LIB_DIR) || isPackage(p.fileName))) return [];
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
    signatures: (path, offset) =>
      guard(undefined, () => {
        const file = sourceOf(path);
        const found = file && service.getSignatureHelpItems(file.fileName, offset, {});
        if (!found) return undefined;
        const textOf = (parts: ts.SymbolDisplayPart[] | undefined) =>
          ts.displayPartsToString(parts);
        const said = (documentation: string) => (documentation ? { documentation } : {});
        return {
          signatures: found.items.map((item) => {
            let label = textOf(item.prefixDisplayParts);
            const parameters = item.parameters.map((p, i) => {
              if (i) label += textOf(item.separatorDisplayParts);
              const from = label.length;
              label += textOf(p.displayParts);
              return {
                label: [from, label.length] as [number, number],
                ...said(textOf(p.documentation)),
              };
            });
            label += textOf(item.suffixDisplayParts);
            return { label, parameters, ...said(textOf(item.documentation)) };
          }),
          active: found.selectedItemIndex,
          parameter: found.argumentIndex,
        };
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
            if (isPackage(d.fileName) && !files.has(d.fileName))
              return { ...base, lib: d.fileName.slice(PACKAGES.length) };
            return d.fileName.startsWith(LIB_DIR)
              ? { ...base, lib: d.fileName.slice(LIB_DIR.length) }
              : { ...base, path: toRelative(d.fileName) };
          },
        );
      }),
  };
}
