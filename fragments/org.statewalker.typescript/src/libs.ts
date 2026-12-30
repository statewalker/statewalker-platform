// TypeScript's own libraries (`lib.es2022.d.ts`, `lib.dom.d.ts`, …), which the language service
// reads before anything else. They are files of the `typescript-js` package, so a host gives them:
// on Node `./node` reads them from the package; a page, or the Worker of a tab, fetches them from
// where its build copied them (`fetchLibs(base)`). A host that gives none has no language
// service: its commands say so. Loaded once per runtime, with every library each one references.

/** Reads one library file by its name ("lib.dom.d.ts"); undefined when there is none. */
export type LibLoader = (name: string) => Promise<string | undefined>;

/** The libraries a project starts from: ES2022 with the DOM, as a web page's code needs. */
export const DEFAULT_LIBS = ["lib.es2022.full.d.ts"] as const;

let current: LibLoader | undefined;
let loaded: Promise<ReadonlyMap<string, string>> | undefined;

/** Gives the language service its libraries; a host's entry calls it once, before the runtime
 * starts (`useTypeScriptLibs(nodeLibs)`, `useTypeScriptLibs(fetchLibs(url))`). None: the host
 * has no language service. */
export function useTypeScriptLibs(loader: LibLoader | undefined): void {
  current = loader;
  loaded = undefined;
}

/** The loader a host gave, if any. */
export const typeScriptLibs = (): LibLoader | undefined => current;

let registry = "https://registry.npmjs.org";

/** Where the types of npm packages come from: the npm registry, or a mirror of it a host names
 * in its entry. */
export function useTypesRegistry(url: string): void {
  registry = url;
}

export const typesRegistry = (): string => registry;

/** A loader fetching `<base><name>`: the files a build copied beside the page. */
export const fetchLibs =
  (base: string | URL): LibLoader =>
  async (name) => {
    const res = await fetch(new URL(name, base));
    return res.ok ? res.text() : undefined;
  };

const REFERENCE = /^\/\/\/\s*<reference\s+lib\s*=\s*["']([^"']+)["']/gm;

/** `lib="dom.iterable"` names the file `lib.dom.iterable.d.ts`. */
export const libFileName = (lib: string) => `lib.${lib.toLowerCase()}.d.ts`;

/** The libraries `roots` name and every library they reference, by file name. */
export async function loadLibs(
  loader: LibLoader,
  roots: readonly string[] = DEFAULT_LIBS,
): Promise<ReadonlyMap<string, string>> {
  const libs = new Map<string, string>();
  const queue = [...roots];
  while (queue.length) {
    const batch = queue.splice(0).filter((name) => !libs.has(name));
    const texts = await Promise.all(batch.map((name) => loader(name)));
    batch.forEach((name, i) => {
      const text = texts[i];
      if (text === undefined || libs.has(name)) return;
      libs.set(name, text);
      for (const [, lib] of text.matchAll(REFERENCE)) if (lib) queue.push(libFileName(lib));
    });
  }
  return libs;
}

/** The libraries of the host's loader, loaded once; undefined when the host gave none. */
export function hostLibs(): Promise<ReadonlyMap<string, string>> | undefined {
  if (!current) return undefined;
  if (!loaded) {
    const loader = current;
    loaded = loadLibs(loader).then((libs) => {
      if (!libs.size) throw new Error("TypeScript's libraries were not found");
      return libs;
    });
    // a failed load is tried again on the next use
    loaded.catch(() => {
      if (current === loader) loaded = undefined;
    });
  }
  return loaded;
}
