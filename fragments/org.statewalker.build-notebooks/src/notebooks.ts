// The pipeline of a site of notebooks (statewalker/statewalker-root#859, #1159). An edit runs what
// depends on it alone:
//
//   sources ─► note: the titles ─► page: each notebook's page, any other file copied ─► index
//           └► scan: what each piece of code imports ─► reach: the code that pages import ─► module
//
// So a page is made again when it changes, or when the menu does (a notebook added, removed or
// named otherwise). Code goes to the site only when a page imports it, itself or by another module:
// what runs on a server, a test or a configuration is never published by lying in the project.
// What the site needs of the CDN is put in it (./site-packages.ts), and what it says in the file its
// search reads. Pages and modules are made by the fragment's server part, which holds the compilers.

import { type BuildTarget, PROBLEMS, type Problem, SOURCES } from "@statewalker/fragment.build/api";
import { concat, reportProblems, writeBytes } from "@statewalker/fragment.build/builder";
import { SITE_CODE, type SqlSitesApi } from "@statewalker/fragment.sql-tables/api";
import { type BuilderDef, makeProjectIgnore, type TaskContext } from "@statewalker/webrun-builder";
import {
  type Cdn,
  DEFAULT_CDN,
  DEFAULT_RUNTIME,
  ID,
  type NotebooksConfig,
  type NotebooksServerApi,
  type Section,
} from "./api.js";
import {
  hrefOf,
  importsIn,
  isCarried,
  isCode,
  isConfig,
  isKit,
  isMarkdown,
  isPictured,
  localPath,
  modulePath,
  pagePath,
  picturePath,
  scriptPath,
  scriptsOf,
  sourcesOf,
  titleOf,
} from "./names.js";
import { SEARCH_CODE, SEARCH_INDEX, SEARCH_SCRIPT, type SearchEntry } from "./search.js";
import { indexHtml, siteOf, stylesOf } from "./site.js";
import { NEEDS, packageTasks } from "./site-packages.js";
import type { Mapped } from "./source-map.js";
import { ASKS, DATABASES, databasesOf, SAVED, SQL_CODE, sqlTasks } from "./sql.js";

const DEF = "notebook";
const OUTPUTS = "pages";
/** Each notebook's page and title, by its path. */
const NOTES = "notes";
/** What a page imports of the project (`string[]`), by its source; and what a piece of code does. */
const PAGE_IMPORTS = "page-imports";
const CODE_IMPORTS = "code-imports";
/** The code that goes to the site: its source, by the module it becomes (a source of another
 * extension in its place writes the same file, so it is the same row). */
const REACHED = "reached";
const MODULES = "modules";
/** What a page says (`Section[]`), by its source. */
const SECTIONS = "sections";

const INDEX = "index.html";

/** The files whose output is `page` (an `.html`), in the order that decides whose it is: the
 * `.html` itself (a page of its own or a Notebook Kit document), then the notebooks of its name. */
const claimants = (page: string) => {
  const base = page.replace(/\.html$/i, "");
  return [`${base}.html`, `${base}.md`, `${base}.markdown`, `${base}.htm`];
};

/** An output row's key: the file it is written to, then its source (each row has one producer,
 * and `dispose` removes the file each row names). */
const rowKey = (out: string, source: string) => JSON.stringify([out, source]);
const rowOut = (key: string): string => {
  try {
    const parsed = JSON.parse(key);
    if (Array.isArray(parsed) && typeof parsed[0] === "string") return parsed[0];
  } catch {}
  return key;
};

/** The source that an import of the file `from` means; undefined when there is none. */
async function meant(
  has: (path: string) => Promise<boolean>,
  from: string,
  specifier: string,
): Promise<string | undefined> {
  const path = localPath(from, specifier);
  for (const source of path === undefined ? [] : sourcesOf(path))
    if (await has(source)) return source;
  return undefined;
}

const missing = (path: string, specifier: string): Problem => ({
  builder: ID,
  path,
  severity: "error",
  message: `It imports ${specifier}, which is not in the project`,
});

/** Where a site's packages come from: its CDN, and its server when the site has them itself. */
function cdnOf({ cdn = DEFAULT_CDN, packages }: NotebooksConfig): Cdn {
  const [origin] = /^https:\/\/[^/]+(?=\/)/.exec(cdn) ?? [];
  return { cdn, ...(origin && packages !== "cdn" && { origin }) };
}

/** The files that are drawn as pictures: how their names end, and the SVG of one. */
export interface Pictures {
  pictured: readonly string[];
  of(uri: string): Promise<string>;
}

/** The notebooks' builder, with its fragment's server part: what makes a page and a module, what
 * fetches a package, and where packages are kept; `sql`: what answers `sql` cells, where there is. */
export function pipeline(
  target: BuildTarget,
  server: NotebooksServerApi,
  sql?: SqlSitesApi,
  pictures?: Pictures,
): BuilderDef[] {
  const { storage, page: render, module: compile, fetched } = server;
  const config = target.config as NotebooksConfig;
  const excluded = makeProjectIgnore((config.exclude ?? []).join("\n"));
  const read = async (path: string) => {
    const chunks: Uint8Array[] = [];
    for await (const c of target.files.read(`/${path}`)) chunks.push(c);
    return concat(chunks);
  };
  const readText = async (path: string) => new TextDecoder().decode(await read(path));
  const remove = (path: string) => target.output.remove(`/${path}`).catch(() => false);
  /** Writes code and, before it, its map: a module read as soon as it is written finds it. None:
   * what was there goes. */
  const writeMapped = async (out: string, made: Mapped | undefined) => {
    if (made) {
      await writeBytes(target.output, `${out}.map`, made.map);
      await writeBytes(target.output, out, made.code);
    } else for (const path of [out, `${out}.map`]) await remove(path);
  };
  /** Whether a file other than `source` writes the page `out` (a `.htm` only when it is a
   * Notebook Kit document: a plain one is copied as itself). */
  const claimedByAnother = async (out: string, source: string) => {
    if (!/\.html$/i.test(out)) return false;
    for (const other of claimants(out)) {
      if (other === source || !(await target.files.exists(`/${other}`))) continue;
      if (!/\.htm$/i.test(other) || isKit(other, await readText(other))) return true;
    }
    return false;
  };
  const cdn = cdnOf(config);
  const urls = {
    ...cdn,
    runtime: config.runtime ?? DEFAULT_RUNTIME,
    ...(config.styles && { styles: config.styles }),
    ...(pictures?.pictured.length && { pictured: pictures.pictured }),
  };
  /** The site as its notebooks make it. */
  const siteFrom = async (ctx: TaskContext) =>
    siteOf(
      target.project.name,
      config,
      (await ctx.list(NOTES)).map(({ value }) => value as { page: string; title: string }),
    );
  /** Whether the application ships what a page asks with. */
  let ships: Promise<boolean> | undefined;
  const hasSql = () => {
    ships ??= sql ? sql.file(SITE_CODE).then((code) => !!code) : Promise.resolve(false);
    return ships;
  };
  const hasSource = (ctx: TaskContext) => async (path: string) =>
    (await ctx.get(SOURCES, path)) !== undefined;

  return [
    {
      id: "note",
      inputs: [SOURCES],
      outputs: [NOTES],
      async run(ctx) {
        const path = ctx.key;
        await ctx.get(SOURCES, path);
        if (excluded(path) || (!isMarkdown(path) && !/\.html?$/i.test(path))) return;
        const text = await readText(path);
        if (!isMarkdown(path) && !isKit(path, text)) return;
        const page = pagePath(path);
        for (const other of claimants(page)) {
          if (other === path) break;
          if (await hasSource(ctx)(other)) return; // its page is that file's
        }
        ctx.emit(NOTES, path, { page, title: titleOf(path, text) });
      },
    },
    {
      id: DEF,
      inputs: [SOURCES],
      reads: [NOTES, ...(sql ? [DATABASES] : [])],
      outputs: [OUTPUTS, PAGE_IMPORTS, NEEDS, SECTIONS, PROBLEMS, ...(sql ? [ASKS, SAVED] : [])],
      async run(ctx) {
        const path = ctx.key;
        await ctx.get(SOURCES, path);
        if (isCode(path) || isConfig(path)) return;
        if (excluded(path)) {
          // what was built of it before it was left out goes
          const page = isMarkdown(path) ? pagePath(path) : path;
          if (!(await claimedByAnother(page, path)))
            for (const out of [page, scriptPath(page), `${scriptPath(page)}.map`])
              await remove(out);
          return;
        }
        const bytes = await read(path);
        const text =
          isMarkdown(path) || /\.html?$/i.test(path) ? new TextDecoder().decode(bytes) : "";
        if (!isMarkdown(path) && !isKit(path, text)) {
          await writeBytes(target.output, path, bytes);
          ctx.emit(OUTPUTS, rowKey(path, path), { out: path });
          if (pictures && isPictured(path, pictures.pictured)) {
            const out = picturePath(path);
            try {
              await writeBytes(
                target.output,
                out,
                await pictures.of(`${target.project.uri}/${hrefOf(path)}`),
              );
              ctx.emit(OUTPUTS, rowKey(out, path), { out });
            } catch (e) {
              const message = `It can't be drawn: ${e instanceof Error ? e.message : e}`;
              reportProblems(ctx, DEF, [{ builder: ID, path, severity: "error", message }]);
            }
          }
          const scripts = scriptsOf(text);
          if (scripts.length) ctx.emit(PAGE_IMPORTS, path, scripts);
          return;
        }
        // a page another file writes (an `.html` of its own, or a notebook before this one) is
        // that file's: this notebook is a problem, and writes nothing
        const out = pagePath(path);
        for (const other of claimants(out)) {
          if (other === path) break;
          if (!(await hasSource(ctx)(other))) continue;
          reportProblems(ctx, DEF, [
            {
              builder: ID,
              path,
              severity: "error",
              message: `Its page ${out} is ${other}'s: rename one of them`,
            },
          ]);
          return;
        }
        const { page, script, imports, needs, sections, asks, problems } = await render(
          path,
          text,
          urls,
          await siteFrom(ctx),
          (await hasSql())
            ? { code: SQL_CODE, databases: await databasesOf(ctx, path, text, excluded) }
            : undefined,
        );
        for (const specifier of imports)
          if (!(await meant(hasSource(ctx), path, specifier)))
            problems.push(missing(path, specifier));
        reportProblems(ctx, DEF, problems);
        if (page === undefined) return;
        await writeMapped(scriptPath(out), script);
        await writeBytes(target.output, out, page);
        for (const made of script ? [`${scriptPath(out)}.map`, scriptPath(out), out] : [out])
          ctx.emit(OUTPUTS, rowKey(made, path), { out: made });
        if (imports.length) ctx.emit(PAGE_IMPORTS, path, imports);
        if (needs) ctx.emit(NEEDS, path, needs);
        if (sections) ctx.emit(SECTIONS, path, { page: out, sections });
        if (asks) ctx.emit(ASKS, path, asks.live);
        for (const { out, ...query } of asks?.saved ?? []) ctx.emit(SAVED, out, { path, ...query });
      },
      async dispose(key, outputs) {
        // the files this source wrote, as its rows name them (a plain `.htm` is copied as itself,
        // a Notebook Kit `.htm` is rendered to `.html`: only the row knows which)
        // a page that another file claims is that file's now (it may have written it already,
        // as tasks run in key order): it stays
        for (const o of outputs) {
          if (o.collection !== OUTPUTS) continue;
          const out = rowOut(o.key);
          // what goes with a page is its owner's too
          if (!(await claimedByAnother(out.replace(/(\.html)\.js(\.map)?$/i, "$1"), key)))
            await remove(out);
        }
      },
    },
    {
      id: "index",
      kind: "reduce",
      // after the pages: one that is no more has removed its file by then
      inputs: [NOTES, OUTPUTS],
      outputs: ["index", NEEDS],
      async run(ctx) {
        const pages = await ctx.list(OUTPUTS);
        if (pages.some(({ key }) => rowOut(key) === INDEX)) return;
        const site = await siteFrom(ctx);
        if (!site.menu.length) await remove(INDEX);
        else {
          await writeBytes(target.output, INDEX, indexHtml(site, urls));
          ctx.emit("index", INDEX, true);
          if (cdn.origin)
            ctx.emit(NEEDS, "", {
              urls: stylesOf(urls).filter((url) => isCarried(url, cdn)),
              library: [],
            });
        }
      },
    },
    {
      id: "search",
      kind: "reduce",
      inputs: [SECTIONS],
      reads: [NOTES],
      outputs: ["search"],
      async run(ctx) {
        const index: SearchEntry[] = [];
        for (const { key, value } of await ctx.list(SECTIONS)) {
          const { page, sections } = value as { page: string; sections: Section[] };
          const { title } = ((await ctx.get(NOTES, key)) ?? { title: page }) as { title: string };
          index.push([page, title, sections]);
        }
        if (!index.length) {
          for (const path of [SEARCH_INDEX, SEARCH_SCRIPT]) await remove(path);
          return;
        }
        await writeBytes(target.output, SEARCH_INDEX, JSON.stringify(index));
        await writeBytes(target.output, SEARCH_SCRIPT, SEARCH_CODE);
      },
    },
    {
      id: "scan",
      inputs: [SOURCES],
      outputs: [CODE_IMPORTS],
      async run(ctx) {
        const path = ctx.key;
        await ctx.get(SOURCES, path);
        if (!isCode(path)) return;
        // code that no page imports may be anything: what is wrong with it is told of a module
        const source = await readText(path);
        const { imports, problem } = await compile(path, source, cdn);
        // one that does not compile keeps its last good code in the site, and what that imports
        ctx.emit(CODE_IMPORTS, path, problem ? importsIn(source) : imports);
      },
    },
    {
      id: "reach",
      kind: "reduce",
      inputs: [PAGE_IMPORTS],
      reads: [CODE_IMPORTS, SOURCES],
      outputs: [REACHED, PROBLEMS],
      async run(ctx) {
        const reached = new Map<string, string>();
        const problems: Problem[] = [];
        const follow = async (from: string, specifiers: readonly string[], told: boolean) => {
          for (const specifier of specifiers) {
            const source = await meant(hasSource(ctx), from, specifier);
            if (source === undefined) {
              if (told) problems.push(missing(from, specifier));
              continue;
            }
            if (!isCode(source)) continue; // data: copied as it is
            const out = modulePath(source);
            const other = reached.get(out);
            if (other === source) continue;
            if (other !== undefined) {
              problems.push({
                builder: ID,
                path: source,
                severity: "error",
                message: `Its module ${out} is ${other}'s: rename one of them`,
              });
              continue;
            }
            reached.set(out, source);
            await follow(source, ((await ctx.get(CODE_IMPORTS, source)) ?? []) as string[], true);
          }
        };
        // a page's own missing imports are its problems already
        for (const { key, value } of await ctx.list(PAGE_IMPORTS))
          await follow(key, value as string[], false);
        for (const [out, source] of reached) ctx.emit(REACHED, out, source);
        reportProblems(ctx, "reach", problems);
      },
    },
    {
      id: "module",
      inputs: [REACHED],
      reads: [SOURCES],
      outputs: [MODULES, NEEDS, PROBLEMS],
      async run(ctx) {
        const out = ctx.key;
        const path = (await ctx.get(REACHED, out)) as string;
        if ((await ctx.get(SOURCES, path)) === undefined) return;
        const { code, map, needs, problem } = await compile(path, await readText(path), cdn);
        reportProblems(ctx, "module", problem ? [problem] : []);
        // one that does not compile leaves its last good code
        if (code !== undefined) await writeMapped(out, { code, map: map ?? "" });
        ctx.emit(MODULES, out, path);
        if (needs) ctx.emit(NEEDS, path, needs);
      },
      async dispose(_, outputs) {
        for (const o of outputs) if (o.collection === MODULES) await writeMapped(o.key, undefined);
      },
    },
    ...(sql ? sqlTasks(target, sql, readText) : []),
    ...(cdn.origin ? packageTasks(target.output, storage, fetched, cdn.origin) : []),
  ];
}
