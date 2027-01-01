// What a source of a site of notebooks is, by its name, and where what it makes goes. No compiler
// here: the runtime half reads it.

import type { Cdn } from "./api.js";

/** Whether a source is a Markdown file, and so a notebook. */
export const isMarkdown = (path: string) => /\.(md|markdown)$/i.test(path);

/** Whether an `.html` file is a Notebook Kit document (its root is `<notebook>`). */
export const isKit = (path: string, text: string) =>
  /\.html?$/i.test(path) && /<notebook[\s>]/i.test(text);

/** Whether a source is code: it goes to the site only when a page or its modules import it. */
export const isCode = (path: string) => /\.([cm]?[jt]s|[jt]sx)$/i.test(path);

/** What tools read of a project, and no page: never copied. */
export const isConfig = (path: string) =>
  /^(package(-lock)?\.json|pnpm-(lock|workspace)\.yaml|tsconfig(\..+)?\.json|wrangler\.(jsonc?|toml)|biome\.jsonc?)$/i.test(
    path.split("/").pop() ?? "",
  );

/** A notebook's page path: its own, with `.html`. */
export const pagePath = (path: string) => path.replace(/\.(md|markdown|html?)$/i, ".html");

/** Whether a file is one that the site shows as a picture. */
export const isPictured = (path: string, pictured: readonly string[] = []) =>
  pictured.some((ending) => path.toLowerCase().endsWith(ending.toLowerCase()));

/** Where its picture is: beside it. */
export const picturePath = (path: string) => `${path}.svg`;

/** The path of the module that runs a page's cells: beside it. */
export const scriptPath = (page: string) => `${page}.js`;

/** A module's path in the site: its own, with `.js`. */
export const modulePath = (path: string) => path.replace(/\.([cm]?[jt]s|[jt]sx)$/i, ".js");

/** `to` as a page or a module at `from` names it: both paths of the site. */
export function relativeTo(from: string, to: string): string {
  const base = from.split("/").slice(0, -1);
  const at = to.split("/");
  let same = 0;
  while (same < base.length && same < at.length - 1 && base[same] === at[same]) same++;
  const up = "../".repeat(base.length - same);
  return `${up || "./"}${at.slice(same).join("/")}`;
}

/** A path as an address: what would end it, or escape, is escaped ("C#.html"). */
export const hrefOf = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/** Whether an import names a file of the project, not a package or an address. */
export const isLocal = (specifier: string) => /^\.{0,2}\//.test(specifier);

/** The project's path that `specifier` names from the file `from`; undefined outside of the project. */
export function localPath(from: string, specifier: string): string | undefined {
  const at = specifier.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of specifier.replace(/[?#].*$/, "").split("/")) {
    if (part === "..") {
      if (!at.length) return undefined;
      at.pop();
    } else if (part && part !== ".") at.push(part);
  }
  return at.join("/");
}

/** The sources an import of the project's file `path` may mean: itself, or the TypeScript that
 * becomes that JavaScript. */
export function sourcesOf(path: string): string[] {
  const base = /^(.*)\.([cm]?)jsx?$/i.exec(path);
  return base ? [path, ...["ts", "tsx", "mts", "jsx"].map((e) => `${base[1]}.${e}`)] : [path];
}

/** Where the packages of a site are in it. */
export const PACKAGES = "_npm";

const ENDING = /\.(?:js|css|wasm|json|csv|woff2|png|svg|gif)$/i;
/** A part of an address as a name of a file: what can't be in one is `~` and its code. */
const named = (part: string) => {
  let text = part;
  try {
    // some hosts escape "^", some do not
    text = decodeURIComponent(part);
  } catch {
    // a "%" that escapes nothing
  }
  return text.replace(
    /[^\w@.-]/gu,
    (c) => `~${(c.codePointAt(0) as number).toString(16).padStart(2, "0")}`,
  );
};

/** The path in the site of the CDN's file `url`: by its address, so that a page names it before it
 * is fetched. Two addresses never have one path, and none is the folder of another ("sql.js" and
 * "sql.js/dist/a.wasm"): a file ends as what it is (with no ending, a module), a folder does not. */
export function packagePath(url: string): string {
  const { host, pathname, search } = new URL(url);
  const parts = pathname.split("/").slice(1);
  const last = parts.pop() ?? "";
  const [ending = ".js"] = ENDING.exec(last) ?? [];
  const file = named(last) + named(search);
  return [
    PACKAGES,
    ...[host, ...parts].map((part) => named(part) + (ENDING.test(part) ? "~" : "")),
    // "a" is a.js, so "a.js" is not
    search || /\.js$/i.test(ending) ? `${file}${ending}` : file,
  ].join("/");
}

/** The address of the package that an import names; undefined for a file of the project. */
export function addressOf(specifier: string, cdn: string): string | undefined {
  if (isLocal(specifier)) return undefined;
  if (/^[a-z][a-z0-9+.-]*:/i.test(specifier) && !specifier.startsWith("npm:")) return specifier;
  return `${cdn}${specifier.replace(/^npm:/, "")}`;
}

/** Whether the site has the file at `url` itself. */
export const isCarried = (url: string, { origin }: Pick<Cdn, "origin">) =>
  !!origin && url.startsWith(`${origin}/`);

/** How a file at `from` of the site names the one at `url`. */
export const placed = (from: string, url: string, at: Pick<Cdn, "origin">): string =>
  isCarried(url, at) ? relativeTo(from, packagePath(url)) : url;

/** How a built page or module at `from` imports what its source imports as `specifier`. */
export function builtSpecifier(from: string, specifier: string, at: Cdn): string {
  if (isLocal(specifier)) {
    const path = localPath(from, specifier);
    if (path === undefined) return specifier;
    return relativeTo(from, isCode(path) ? modulePath(path) : path);
  }
  return placed(from, addressOf(specifier, at.cdn) ?? specifier, at);
}

/** The files of the project that `code` imports, as its text says it: for code that does not
 * compile, or that nothing compiles. */
export const importsIn = (code: string): string[] =>
  [...code.matchAll(/\b(?:from|import)\s*\(?\s*(["'])([^"'\n]+)\1/g)]
    .map((m) => m[2] as string)
    .filter(isLocal);

/** The code of the project that an HTML text loads: its scripts, and what those written in it
 * import. */
export const scriptsOf = (html: string): string[] => [
  ...[...html.matchAll(/<script\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/gi)]
    .map((m) => m[1] as string)
    .filter((src) => !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src))
    .map((src) => (isLocal(src) ? src : `./${src}`)),
  ...[
    ...html.matchAll(/<script\b[^>]*?\stype\s*=\s*["']?module\b[^>]*>([\s\S]*?)<\/script/gi),
  ].flatMap((m) => importsIn(m[1] as string)),
];

/** The properties at the top of a Markdown text (`key: value` lines), and the text after them. */
export function frontMatter(text: string): { properties: Record<string, string>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(text);
  if (!match) return { properties: {}, body: text };
  const properties: Record<string, string> = {};
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const [, key, value] = /^([\w-]+):\s*(.*?)\s*$/.exec(line) ?? [];
    if (key) properties[key] = (value ?? "").replace(/^(["'])(.*)\1$/, "$2");
  }
  return { properties, body: text.slice(match[0].length) };
}

const unescaped = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => {
    return { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" }[name as string] ?? "";
  });

/** A notebook's title: what it says of itself, its first heading, or its file's name. */
export function titleOf(path: string, text: string): string {
  const named = (path.split("/").pop() ?? path).replace(/\.\w+$/, "");
  if (!isMarkdown(path)) {
    const title = /<title>([^<]*)<\/title>/i.exec(text)?.[1]?.trim();
    return title ? unescaped(title) : named;
  }
  const { properties, body } = frontMatter(text);
  if (properties.title) return properties.title;
  // a "#" line in a code block is no heading
  const prose = body.replace(
    /^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?(\n {0,3}\2[^\n]*|$(?![\s\S]))/gm,
    "",
  );
  const heading = /^ {0,3}# +(.+?)(?: +#+)? *\r?$/m.exec(prose)?.[1];
  return heading?.replace(/[*_`]|\\(?=\$)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") || named;
}
