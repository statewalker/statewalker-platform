// The client modules' pipeline (statewalker/statewalker-root#859): one map builder over the
// sources, one task per file, each reading only its own file, so an edit transforms that file
// alone. A module (TS, TSX, JSX, JS) is transformed by the fragment's server part
// (src/transform.ts), which holds the compiler; any other file is copied. A syntax error is the
// file's problem, and its last good output stays. Beside each module goes its source map.
//
// A stylesheet is one task more: copied, or, when it starts from Tailwind, made with the rules of
// the classes that the page's files hold, so it is made again only when those change.

import {
  type BuildTarget,
  insideProject,
  PROBLEMS,
  SOURCES,
} from "@statewalker/fragment.build/api";
import { concat, readText, reportProblems, writeBytes } from "@statewalker/fragment.build/builder";
import type { BuilderDef, TaskContext } from "@statewalker/webrun-builder";
import {
  DEFAULT_CDN,
  ID,
  MODULE_EXTENSIONS,
  type ModulesConfig,
  type ModulesServerApi,
} from "./api.js";
import { sourceMap, withMap } from "./source-map.js";

const DEF = "module";
const OUTPUTS = "modules";
const STYLE = "style";
/** The stylesheets of the page. */
const SHEETS = "sheets";
/** What each file of the page holds that could be a class. */
const CLASSES = "classes";
const PACKAGE = "package.json";

const isModule = (path: string) =>
  !path.endsWith(".d.ts") && MODULE_EXTENSIONS.some((e) => path.endsWith(e));

/** A module's output path: its own, with `.js`. */
export const outputPath = (path: string) =>
  isModule(path) ? path.replace(/\.(tsx?|mts|jsx|mjs|js)$/, ".js") : path;

/** Where classes are looked for, beside the modules; a longer file is a library's. */
const MARKUP = /\.(html?|svg|md)$/;
const MOST_TEXT = 500_000;
/** The words of `text` that could be classes of Tailwind, once each. */
export const classesIn = (text: string): string[] =>
  // cut at each sign for `class=flex`, and at spaces and quotes alone for `data-[state=open]:flex`
  [...new Set([/[\s"'`<>{}=;,]+/, /[\s"'`]+/].flatMap((ends) => text.split(ends)))]
    .filter((word) => /^[\w@!*[-]\S{0,99}$/.test(word))
    .sort();

const isTailwind = (css: string) =>
  /^\s*@(import\s+["']tailwindcss(\/|["'])|tailwind\b)/m.test(css);

/** The path that `spec` names from the file `from`; undefined outside the project. */
function besides(from: string, spec: string): string | undefined {
  const parts = from.split("/").slice(0, -1);
  for (const part of spec.split("/")) {
    if (part === "..") {
      if (parts.pop() === undefined) return undefined;
    } else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/** A file of the project as text, its row read too: the task runs again when it changes. */
async function textAt(ctx: TaskContext, target: BuildTarget, path: string) {
  await ctx.get(SOURCES, path);
  return readText(target.files, path);
}

/** The versions of the packages that package.json names, of those a CDN takes. */
async function versionsOf(ctx: TaskContext, target: BuildTarget): Promise<Record<string, string>> {
  try {
    const json = JSON.parse((await textAt(ctx, target, PACKAGE)) ?? "{}") as Record<string, object>;
    return Object.fromEntries(
      Object.entries({ ...json.devDependencies, ...json.dependencies }).flatMap(([name, v]) =>
        typeof v === "string" && /^[~^]?\d[\w.+-]*$/.test(v) ? [[name, v]] : [],
      ),
    );
  } catch {
    // one that is being written, or no package.json of a package
    return {};
  }
}

/** The stylesheets that `source` imports by a path, and those they do, by their paths. */
async function importsOf(ctx: TaskContext, target: BuildTarget, path: string, source: string) {
  const found: Record<string, string> = {};
  const read = async (from: string, css: string) => {
    for (const [, spec = ""] of css.matchAll(/@import\s+["'](\.{1,2}\/[^"']+)["']/g)) {
      const at = besides(from, spec);
      if (at === undefined || at in found) continue;
      const text = await textAt(ctx, target, at);
      if (text === undefined) continue;
      found[at] = text;
      await read(at, text);
    }
  };
  await read(path, source);
  return found;
}

/** The client modules' builder; `work`: its server part, which holds the compilers. */
export function pipeline(target: BuildTarget, work: ModulesServerApi): BuilderDef[] {
  const config = target.config as ModulesConfig;
  const options = {
    production: config.production === true,
    cdn: config.cdn === undefined ? DEFAULT_CDN : config.cdn,
  };
  // a build with a folder outside the project never starts, and says why
  const root = config.root === undefined ? "" : `${insideProject(config.root, "folder of pages")}/`;
  const outOf = (path: string) => outputPath(path.slice(root.length));
  /** How the module `out` names its source, when the pages have a folder of their own. */
  const namedFrom = (out: string, path: string) =>
    root
      ? `${"../".repeat(`${target.outputPath}/${out}`.split("/").length - 1)}${path}`
      : undefined;
  const mapped = config.sourcemap ?? !options.production;
  const include = config.include?.map((path) => path.replace(/^\.?\/+|\/+$/g, ""));
  const isIncluded = (path: string) =>
    !include || include.some((at) => at === "" || path === at || path.startsWith(`${at}/`));
  return [
    {
      id: DEF,
      inputs: [SOURCES],
      outputs: [OUTPUTS, SHEETS, CLASSES, PROBLEMS],
      async run(ctx) {
        const path = ctx.key;
        if (!path.startsWith(root) || !isIncluded(path)) return;
        await ctx.get(SOURCES, path);
        const chunks: Uint8Array[] = [];
        for await (const c of target.files.read(`/${path}`)) chunks.push(c);
        const bytes = concat(chunks);
        if (path.endsWith(".css")) {
          ctx.emit(SHEETS, path, 1);
          return;
        }
        if ((isModule(path) || MARKUP.test(path)) && bytes.length <= MOST_TEXT)
          ctx.emit(CLASSES, path, classesIn(new TextDecoder().decode(bytes)));
        const out = outOf(path);
        if (!isModule(path)) {
          await writeBytes(target.output, out, bytes);
          ctx.emit(OUTPUTS, path, { out });
          return;
        }
        const source = new TextDecoder().decode(bytes);
        const { code, problem } = await work.transform(path, source, {
          ...options,
          ...(options.cdn === false ? {} : { versions: await versionsOf(ctx, target) }),
        });
        if (code === undefined) {
          reportProblems(ctx, DEF, problem ? [problem] : []);
          return;
        }
        const map = mapped ? sourceMap(path, source, code, namedFrom(out, path)) : undefined;
        // the map first: a module read as soon as it is written finds it
        if (map) await writeBytes(target.output, `${out}.map`, map);
        else await target.output.remove(`/${out}.map`).catch(() => false);
        await writeBytes(target.output, out, map ? withMap(out, code) : code);
        ctx.emit(OUTPUTS, path, { out });
      },
      async dispose(key, outputs) {
        if (!outputs.some((o) => o.collection === OUTPUTS)) return;
        for (const out of [outOf(key), `${outOf(key)}.map`])
          await target.output.remove(`/${out}`).catch(() => false);
      },
    },
    {
      id: STYLE,
      inputs: [SHEETS],
      reads: [SOURCES, CLASSES],
      outputs: [PROBLEMS],
      async run(ctx) {
        const path = ctx.key;
        const source = (await textAt(ctx, target, path)) ?? "";
        if (!isTailwind(source)) {
          const chunks: Uint8Array[] = [];
          for await (const c of target.files.read(`/${path}`)) chunks.push(c);
          await writeBytes(target.output, outOf(path), concat(chunks));
          return;
        }
        const classes = (await ctx.list(CLASSES)).flatMap((row) => row.value as string[]);
        const { code, problem } = await work.style({
          path,
          source,
          imports: await importsOf(ctx, target, path, source),
          classes: [...new Set(classes)].sort(),
        });
        reportProblems(ctx, STYLE, problem ? [{ ...problem, builder: ID }] : []);
        // most edits bring words and no class: an open page is not told of styles that stay the same
        if (code !== undefined && code !== (await readText(target.output, outOf(path))))
          await writeBytes(target.output, outOf(path), code);
      },
      async dispose(key) {
        await target.output.remove(`/${outOf(key)}`).catch(() => false);
      },
    },
  ];
}
