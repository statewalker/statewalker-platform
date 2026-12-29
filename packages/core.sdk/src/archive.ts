// The ARCHIVE of a fragment built alone, which a host installs at run time: what it holds, and the
// recipe that makes it, whatever bundles its modules and wherever its files are. Node's tooling
// (@statewalker/devkit.app.node `buildFragmentArchive`, Rolldown over a folder) and the
// platform's own builder (org.statewalker.build-fragment, esbuild-wasm over a project's files) both
// follow it: which imports are the host's, what each half is built from, how a module is named by
// its content, and what the manifest says.

/** One half of an archive: its module file, its content hash and the bare imports it keeps. */
export interface ArchiveHalf {
  file: string;
  hash: string;
  /** Its static imports: what the host must provide for the module to load. */
  imports: string[];
  /** What it reaches only at run time (a dynamic `import()`, a guarded `require`). */
  optional?: string[];
}

/** An archive's `fragment.json`. */
export interface ArchiveManifest {
  id: string;
  version: string;
  /** The fragment's package name. */
  package: string;
  halves: { runtime: ArchiveHalf; server?: ArchiveHalf; client?: ArchiveHalf };
  /** The host bindings its server half declares (`bindings`): what the fragment supervisor puts
   * in its facet's env, and nothing else. Only `loader` is given to a loaded fragment. */
  bindings?: { loader?: true };
}

/** An archive as a store keeps it: its manifest and its modules by file name. */
export interface StoredArchive {
  manifest: ArchiveManifest;
  files: Record<string, string>;
}

export type HalfName = keyof ArchiveManifest["halves"];
export const HALF_NAMES = ["runtime", "server", "client"] as const satisfies readonly HalfName[];

// ---- the size of its code ---------------------------------------------------------------------

/** The most code a fragment's runtime half may have, in bytes, uncompressed (1 MB). It runs in the
 * application's own object, whose one Worker holds the runtime halves of all its fragments beside
 * the platform, in 128 MB of memory on Cloudflare: what is large belongs in the server half. */
export const RUNTIME_CODE_LIMIT = 1_000_000;
/** The most code a fragment's server half may have, in bytes, uncompressed (16 MB). It is a Worker
 * of its own. workerd and Cloudflare load none over 64 MiB, and this leaves its 128 MB of memory on
 * Cloudflare room for its work. A larger one is split into several fragments. */
export const SERVER_CODE_LIMIT = 16_000_000;

/** Throws when a half of the archive is over its limit (`RUNTIME_CODE_LIMIT`, `SERVER_CODE_LIMIT`):
 * the build and the store ask it. A module that is both halves runs in the application's object, so
 * the runtime half's limit holds. The client half has none: the page loads it, not a Worker. */
export function checkCodeSize({ manifest, files }: StoredArchive): void {
  const { runtime, server } = manifest.halves;
  const text = new TextEncoder();
  const check = (name: string, file: string, limit: number, advice: string) => {
    const size = text.encode(files[file] ?? "").length;
    if (size <= limit) return;
    // rounded up, so that a size just over the limit does not read as the limit
    const mb = (n: number) => `${(Math.ceil(n / 10_000) / 100).toFixed(2)} MB`;
    throw new Error(
      `${manifest.id}: its ${name} code is ${mb(size)}, over the limit of ${mb(limit)}; ${advice}`,
    );
  };
  check("runtime", runtime.file, RUNTIME_CODE_LIMIT, "move what is large to its server part");
  if (server && server.file !== runtime.file)
    check("server", server.file, SERVER_CODE_LIMIT, "split it into several fragments");
}

// ---- which imports are the host's ---------------------------------------------------------------

/** The core packages, the token modules (`/api`) of the platform's fragments, and the readers of
 * texts of `system.files`: the fragments that show a Markdown text or read a type of file need them
 * in the runtime, which has their parsers once. */
const PLATFORM = [
  /^@statewalker\/core\./,
  /^@statewalker\/(system|fragment)\.[^/]+\/api$/,
  /^@statewalker\/system\.files\/(content|embeds|embedded-calls)$/,
];

/** Whether `specifier` names a platform module, which the host provides (not the fragment): a core
 * package, a fragment's `/api`, or a reader of texts (`system.files/content`). Another fragment's
 * other entries (`fragment.git/project`) are library code, bundled into the archive that imports
 * them. */
export function isHostSpecifier(specifier: string): boolean {
  return PLATFORM.some((p) => p.test(specifier));
}

/** The specifiers a page shares with the installed client halves. */
export const PAGE_SPECIFIERS = [
  "react",
  "react/jsx-runtime",
  "react-dom",
  "react-dom/client",
  "@statewalker/core.sdk",
  "@statewalker/core.sdk/a2ui",
  "@statewalker/core.sdk/access",
  "@statewalker/core.sdk/access/sign-in",
  "@statewalker/core.sdk/client",
  "@statewalker/core.sdk/schema",
  "@statewalker/core.sdk/views",
  "@statewalker/core.shell.browser",
  "@statewalker/core.shell.browser/connection",
  "@statewalker/core.ui.view-shadcn",
  "@statewalker/webrun-views",
  "@statewalker/webrun-views-react",
] as const;

/** Whether an archive's client half leaves the import `id` to the page: a shared module, or
 * another core package, which a page that lacks it reports by name. */
export const isPageSpecifier = (id: string): boolean =>
  (PAGE_SPECIFIERS as readonly string[]).includes(id) || /^@statewalker\/core\./.test(id);

// ---- the recipe -----------------------------------------------------------------------------------

/** A half bundled into one module: its code and the bare imports it keeps. */
export interface BuiltModule {
  code: string;
  imports: string[];
  optional: string[];
}

/** What a fragment's definition says that its archive repeats. */
export interface FragmentFacts {
  id: string;
  /** Its client half's module (`client.source`), relative to `src/`. */
  client?: string;
  /** Whether its server half declares the binding `loader`. */
  loader?: boolean;
  /** Whether the definition holds its server part itself (`server`). */
  server?: boolean;
}

/** The fields of the fragment's `package.json` that the archive repeats. */
export interface FragmentPackage {
  name: string;
  version?: string;
  exports?: Record<string, unknown>;
}

/** What each half is built from, relative to the fragment's folder: its definition, its server part
 * when the package has a `./server` entry, its client half when the definition names one. */
export function halfEntries(
  pkg: Pick<FragmentPackage, "exports">,
  facts: Pick<FragmentFacts, "client">,
): { runtime: string; server?: string; client?: string } {
  return {
    runtime: "src/index.ts",
    ...(pkg.exports?.["./server"] ? { server: "src/server.ts" } : {}),
    ...(facts.client ? { client: new URL(facts.client, "file:///src/").pathname.slice(1) } : {}),
  };
}

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The first 16 hex digits of the SHA-256 of `text`: an archive's and a half's hash. */
export async function hash16(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).slice(0, 16);
}

/** A bundled half as its archive lists it, its module named by its content. */
export async function archiveHalf(
  name: HalfName,
  { code, imports, optional }: BuiltModule,
): Promise<ArchiveHalf> {
  const hash = await hash16(code);
  return {
    file: `${name}.${hash}.js`,
    hash,
    imports,
    ...(optional.length ? { optional } : {}),
  };
}

/** The archive's manifest. Without a server module of its own, the runtime module carries the
 * server part when the definition holds one (`facts.server`). */
export function archiveManifest(
  pkg: FragmentPackage,
  facts: FragmentFacts,
  halves: ArchiveManifest["halves"],
): ArchiveManifest {
  const server = halves.server ?? (facts.server ? halves.runtime : undefined);
  return {
    id: facts.id,
    version: pkg.version ?? "0.0.0",
    package: pkg.name,
    halves: {
      runtime: halves.runtime,
      ...(server ? { server } : {}),
      ...(halves.client ? { client: halves.client } : {}),
    },
    ...(facts.loader ? { bindings: { loader: true as const } } : {}),
  };
}

// ---- reading a definition without running it -------------------------------------------------------

const literal = (text: string) => JSON.parse(text) as string;
const STRING = String.raw`"(?:[^"\\]|\\.)*"`;

/**
 * What the archive repeats of a definition, read from its modules' text, never run: `index`
 * (`src/index.ts`) and `api` (`src/api.ts`), both compiled to JavaScript with no comments and no
 * optional whitespace, their strings in double quotes. The id must be a string, or a constant
 * that one of the two modules sets to one (`ID`), and `client.source` a string: throws, saying
 * which is not.
 */
export function readFragmentFacts(index: string, api = ""): FragmentFacts {
  const at = index.indexOf("defineFragment({");
  if (at < 0) throw new Error("src/index.ts has no defineFragment({ … })");
  const definition = topLevel(index.slice(at + "defineFragment(".length));
  const field = (name: string) => definition.find((f) => f.name === name)?.value;
  const id = field("id");
  if (!id) throw new Error("The definition in src/index.ts has no id");
  const constant = (name: string, code: string) =>
    new RegExp(String.raw`(?:^|[\s,;])${name.replace(/\$/g, "\\$&")}=(${STRING})`).exec(code)?.[1];
  // `import { ID as NOTES } from "./api.js"`: the api's own name for it
  const imported = new RegExp(String.raw`([\w$]+) as ${id.replace(/\W/g, "\\$&")}[,}]`).exec(index);
  const value = /^[\w$]+$/.test(id)
    ? (constant(id, index) ?? constant(imported?.[1] ?? id, api))
    : id;
  if (!value || !new RegExp(`^${STRING}$`).test(value))
    throw new Error(
      `The definition's id (${id}) is not a string set in src/index.ts or src/api.ts`,
    );
  const client = field("client");
  const source = client?.startsWith("{")
    ? topLevel(client).find((f) => f.name === "source")?.value
    : undefined;
  if (client && !(source && new RegExp(`^${STRING}$`).test(source)))
    throw new Error("The definition's client.source in src/index.ts is not a string");
  const bindings = field("bindings");
  return {
    id: literal(value),
    ...(source ? { client: literal(source) } : {}),
    ...(bindings && /[{,]loader[:,}]/.test(bindings) ? { loader: true } : {}),
    ...(field("server") ? { server: true } : {}),
  };
}

/** The fields of the object literal that `code` starts with, each value's text. A shorthand field's
 * value is its name; a method has none. Throws where the text can't be followed, so that no field
 * is left out unsaid. */
function topLevel(code: string): { name: string; value: string }[] {
  const parts: string[] = [];
  const end = objectEnd(code, 0, (from, to) => parts.push(code.slice(from, to)));
  if (end < 0) throw unread(code);
  return parts.flatMap((part) => {
    if (!part) return [];
    const m = /^(?:"([^"]+)"|([\w$]+))(?::([\s\S]+))?$/.exec(part);
    const name = m?.[1] ?? m?.[2];
    if (name) return [{ name, value: m?.[3] ?? name }];
    if (/^(?:async |async\*|get |set |\*)?(?:"[^"]+"|[\w$]+)\(/.test(part)) return [];
    throw unread(part);
  });
}

const unread = (code: string) =>
  new Error(
    `The definition in src/index.ts can't be read without running it, at: ${code.slice(0, 60)}`,
  );

/** Where the bracket that opens at `at` closes, or -1; `part` is told the parts that commas
 * separate in it. */
function objectEnd(code: string, at: number, part?: (from: number, to: number) => void): number {
  let depth = 0;
  let from = at + 1;
  for (let i = at; i < code.length; i++) {
    const c = code[i] as string;
    if ("({[".includes(c)) depth++;
    else if (")}]".includes(c)) {
      if (--depth > 0) continue;
      part?.(from, i);
      return i;
    } else if (c === "," && depth === 1) {
      part?.(from, i);
      from = i + 1;
    } else {
      i = tokenEnd(code, i);
      if (i < 0) return -1;
    }
  }
  return -1;
}

/** The last character of the string, template, comment or regular expression that starts at `at`,
 * -1 when it does not end; `at` itself for anything else. */
function tokenEnd(code: string, at: number): number {
  const c = code[at];
  if (c === '"' || c === "'") {
    for (let i = at + 1; i < code.length; i++) {
      if (code[i] === "\\") i++;
      else if (code[i] === c) return i;
    }
    return -1;
  }
  if (c === "`") {
    for (let i = at + 1; i < code.length; i++) {
      if (code[i] === "\\") i++;
      else if (code[i] === "`") return i;
      else if (code[i] === "$" && code[i + 1] === "{") {
        i = objectEnd(code, i + 1);
        if (i < 0) return -1;
      }
    }
    return -1;
  }
  if (c !== "/") return at;
  if (code[at + 1] === "*") {
    const end = code.indexOf("*/", at + 2);
    return end < 0 ? -1 : end + 1;
  }
  return startsRegExp(code.slice(Math.max(0, at - 20), at)) ? (regExpEnd(code, at) ?? at) : at;
}

/** Whether a `/` after the text `before` starts a regular expression, rather than divides. */
const startsRegExp = (before: string) =>
  /(?:^|[(,=:[{!&|?;><*%~^]|(?:^|[^+])\+|(?:^|[^-])-|(?:^|[^\w$.])(?:return|typeof|case|in|of|void|delete|throw|else|do|new|instanceof|await|yield))\s*$/.test(
    before,
  );

function regExpEnd(code: string, at: number): number | undefined {
  let set = false;
  for (let i = at + 1; i < code.length && code[i] !== "\n"; i++) {
    const c = code[i];
    if (c === "\\") i++;
    else if (c === "[") set = true;
    else if (c === "]") set = false;
    else if (c === "/" && !set) return i;
  }
  return undefined;
}
