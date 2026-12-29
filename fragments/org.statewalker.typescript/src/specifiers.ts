// What an import names: the package it is from, and the version it asks for. An import may name a
// package as Node does ("preact/hooks"), with `npm:` ("npm:preact@10/hooks"), or at esm.sh, the CDN
// the builders point a page's imports at ("https://esm.sh/preact@10/hooks").

/** A package, and the version asked for. */
export interface Asked {
  name: string;
  range?: string | undefined;
}

/** A package's name, as the npm registry allows it (old names may have capitals). */
const NAME = /^(?:@[a-z\d~-][\w.~-]*\/)?[a-z\d~-][\w.~-]*$/i;

/** Node's own modules, with `node:` or by their bare names. */
export const BUILTIN =
  /^(?:node:.+|(?:assert|async_hooks|buffer|child_process|cluster|console|crypto|dgram|dns|events|fs|http|http2|https|module|net|os|path|perf_hooks|process|querystring|readline|repl|stream|string_decoder|timers|tls|tty|url|util|v8|vm|worker_threads|zlib)(?:\/.+)?)$/;

/** "preact" of "preact/hooks", "@scope/name" of "@scope/name/sub". */
export const packageOf = (path: string): string =>
  path
    .split("/")
    .slice(0, path.startsWith("@") ? 2 : 1)
    .join("/");

/** The package `specifier` is from, and the bare specifier TypeScript resolves instead (`as`);
 * none when it names no package. */
export function askedBy(specifier: string): (Asked & { as: string }) | undefined {
  if (BUILTIN.test(specifier)) return undefined;
  const explicit = /^(?:npm:|https:\/\/esm\.sh\/)([^?#]+)/.exec(specifier)?.[1];
  if (!explicit) {
    const name = packageOf(specifier);
    return NAME.test(name) ? { name, as: specifier } : undefined;
  }
  const [, name = "", range, rest = ""] =
    /^((?:@[^/@]+\/)?[^/@]+)(?:@([^/]+))?(\/.*)?$/.exec(explicit) ?? [];
  if (!NAME.test(name)) return undefined;
  return { name, ...(range ? { range: decodeURIComponent(range) } : {}), as: name + rest };
}

/** The package of DefinitelyTyped with the types of `name`. */
export const typesOf = (name: string): string =>
  `@types/${name.replace(/^@/, "").replace("/", "__")}`;

/** What a package.json's text asks `name` at: "" for one that is not the registry's (a workspace's,
 * a folder, a git repository); none when it does not name it. */
export function rangeIn(manifest: string | undefined, name: string): string | undefined {
  if (!manifest) return undefined;
  try {
    const json = JSON.parse(manifest) as Record<string, Record<string, unknown> | undefined>;
    for (const group of [
      "dependencies",
      "devDependencies",
      "peerDependencies",
      "optionalDependencies",
    ]) {
      const range = json[group]?.[name];
      if (typeof range !== "string") continue;
      if (range.startsWith("catalog:") || !range) return "latest";
      return /[:/]/.test(range) ? "" : range;
    }
  } catch {
    // not JSON, for now
  }
  return undefined;
}
