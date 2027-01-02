// The files a site is written from, as the chain read them (the build fragment's `Products`): the
// pieces of every file its sources name, searched by their words. Two kinds of file never count:
// those of a site, or a site would cite itself, and those that fewer people may read than the site.

import { Access, Projects, plainUri, uriPath, type Workspace } from "@statewalker/core.sdk";
import { chosen } from "@statewalker/core.sdk/access";
import {
  CONTENT,
  type ContentRow,
  type DocumentPiece,
  PIECES,
  type PiecesRow,
  Products,
  SPLIT,
} from "@statewalker/fragment.build/api";
import { FileContent } from "@statewalker/system.files/api";
import { ID } from "./api.js";
import { CONTENTS, isContents } from "./contents.js";
import { headsOf } from "./heads.js";
import type { Fact } from "./page.js";
import { type Repository, repositoryOf } from "./repository.js";
import { Finder, hashOf, plain } from "./words.js";

/** The most files a site reads, and letters of them. */
export const LIMITS = { files: 1000, letters: 20_000_000 };

const TABLE = /\.(?:csv|tsv|json)$/i;

/** The address of a folder or a file named as it is: what an address reads otherwise is escaped. */
export const addressOf = uriPath;
const under = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

/** Where a site is: its folder's URI as its files are named, and the project that holds it. */
export interface SitePlace {
  uri: string;
  name: string;
  project: string;
  /** Its folder in the project. */
  folder: string;
}

export interface PassageOf {
  path: string;
  piece: DocumentPiece;
  hash: string;
}

export interface Corpus {
  key: string;
  files: string[];
  /** Chosen, and not read: no text can be had from them, or the limit was reached. */
  unread: string[];
  /** The tables among those chosen, read or not: a chart is drawn of them. */
  tables: ReadonlySet<string>;
  passages: readonly PassageOf[];
  finder: Finder<PassageOf>;
  /** Whether a passage, by its fingerprint, is still in it. */
  has(passage: string): boolean;
  /** Whether a fact's file still holds its words. */
  stands(fact: Pick<Fact, "path" | "section" | "quote">): boolean;
  /** What stands above a fact's words in its file (heads.ts). */
  heads(fact: Pick<Fact, "path" | "section">): readonly string[];
}

/** The project, or else the mount, that holds `uri` (as its files are named). */
export async function projectOf(ws: Workspace, uri: string): Promise<string | undefined> {
  const projects = ws.registry.has(Projects.id) ? await ws.require(Projects).list({}) : [];
  const roots = [...ws.mounts().map((m) => m.root), ...projects.map((p) => plainUri(p.uri))];
  return roots
    .map((r) => r.replace(/\/+$/, ""))
    .filter((r) => under(uri, r))
    .sort((a, b) => b.length - a.length)[0];
}

export const textAt = (ws: Workspace, uri: string): Promise<string | undefined> =>
  ws.resource(addressOf(uri)).requireFor(FileContent, undefined).text();

/** The site at `uri`: its folder, its contents page, or a page of it; undefined: none. */
export async function siteAt(ws: Workspace, uri: string): Promise<SitePlace | undefined> {
  const { mount, path } = ws.resource(uri);
  const root = mount.root.replace(/\/+$/, "");
  const at = path ? `${root}/${path}` : root;
  for (const folder of [at, at.slice(0, at.lastIndexOf("/"))]) {
    if (!under(folder, root) || folder === root) continue;
    if (!isContents((await textAt(ws, `${folder}/${CONTENTS}`).catch(() => "")) ?? "")) continue;
    // a text read before its whole folder went is still remembered
    const page = ws.resource(addressOf(`${folder}/${CONTENTS}`)).requireFor(FileContent, undefined);
    if (!(await page.exists())) continue;
    // a site may be a project itself (notebooks.ts): its files are those of the one around it
    const project = await projectOf(ws, folder.slice(0, folder.lastIndexOf("/")));
    if (!project) continue;
    return {
      uri: folder,
      name: folder.slice(folder.lastIndexOf("/") + 1),
      project,
      folder: folder.slice(project.length + 1),
    };
  }
  return undefined;
}

/** The folders of the projects right inside the one at `project`, whose files the chain reads apart. */
async function within(ws: Workspace, project: string): Promise<string[]> {
  if (!ws.registry.has(Projects.id)) return [];
  const uris = (await ws.require(Projects).list({})).map((p) =>
    plainUri(p.uri).replace(/\/+$/, ""),
  );
  return uris.flatMap((uri) =>
    uri !== project && under(uri, project) ? [uri.slice(project.length + 1)] : [],
  );
}

/** The sites of a project, by the contents pages among the files the chain read, and those that are
 * projects in it. */
export async function sitesIn(ws: Workspace, project: string): Promise<SitePlace[]> {
  const rows = await ws.requireFor(Products, undefined).rows<ContentRow>(project, CONTENT);
  const folders = rows.flatMap(({ path }) =>
    path.endsWith(`/${CONTENTS}`) ? [path.slice(0, -CONTENTS.length - 1)] : [],
  );
  const all = [...new Set([...folders, ...(await within(ws, project))])];
  const found = await Promise.all(
    all.map((f) => siteAt(ws, addressOf(`${project}/${f}`)).catch(() => undefined)),
  );
  // of a project inside this one, its own sites
  return found.flatMap((site) => (site?.project === project ? [site] : []));
}

/** What was read of each project's files, while the runtime is awake. */
interface Kept {
  pieces: Map<
    string,
    {
      hash: string;
      passages: PassageOf[];
      plain?: Map<string, string>;
      heads?: Map<string, string[]>;
    }
  >;
  corpora: Map<string, Corpus>;
}
const kept = new WeakMap<Workspace, Map<string, Kept>>();
function keptOf(ws: Workspace, project: string): Kept {
  const all = kept.get(ws) ?? new Map<string, Kept>();
  kept.set(ws, all);
  const own = all.get(project) ?? { pieces: new Map(), corpora: new Map() };
  all.set(project, own);
  return own;
}

const AT_ONCE = 16;
async function eachOf<T>(items: readonly T[], run: (item: T) => Promise<void>): Promise<void> {
  const left = [...items];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let item = left.shift(); item !== undefined; item = left.shift()) await run(item);
    }),
  );
}

/** Whether a file may be read for a site: no site's own, and seen by all who see the site. */
function mayRead(ws: Workspace, site: Pick<SitePlace, "uri" | "project">, sites: SitePlace[]) {
  const own = [...sites.map((s) => s.uri), site.uri].map((u) => u.slice(site.project.length + 1));
  const access = ws.registry.has(Access.id) ? ws.require(Access) : undefined;
  return (path: string) =>
    !own.some((folder) => under(path, folder)) &&
    (!access?.covers || access.covers(addressOf(`${site.project}/${path}`), addressOf(site.uri)));
}

/** The projects whose files were read once, while the runtime is awake. */
const counted = new WeakMap<Workspace, Set<string>>();
const SOON = 500;

const code = new WeakMap<Corpus, Promise<Repository | undefined>>();
/** The files as a repository of code; undefined: they are none. */
export function codeOf(ws: Workspace, site: Pick<SitePlace, "project">, corpus: Corpus) {
  const known =
    code.get(corpus) ??
    repositoryOf(corpus.passages, (path) =>
      textAt(ws, `${site.project}/${path}`).catch(() => undefined),
    );
  code.set(corpus, known);
  return known;
}

/** How many of the project's files each source takes, or leaves out of what the others take.
 * Undefined while the files are still read for the first time; `later` is called after that. */
export async function countOf(
  ws: Workspace,
  site: SitePlace,
  sources: readonly string[],
  later: () => void,
): Promise<number[] | undefined> {
  const known = counted.get(ws) ?? new Set<string>();
  counted.set(ws, known);
  if (!known.has(site.project)) {
    let late = false;
    const ready = ws
      .requireFor(Products, undefined)
      .ready(site.project, [SPLIT])
      .then(() => {
        known.add(site.project);
        if (late) later();
      })
      .catch((e) => console.error(`${ID}: the files of ${site.project} were not read:`, e));
    await Promise.race([ready, new Promise((r) => setTimeout(r, SOON))]);
    if (!known.has(site.project)) {
      late = true;
      return undefined;
    }
  }
  const [content, sites] = await Promise.all([
    ws.requireFor(Products, undefined).rows<ContentRow>(site.project, CONTENT),
    sitesIn(ws, site.project),
  ]);
  const may = mayRead(ws, site, sites);
  const takes = sources.filter((s) => !s.startsWith("!"));
  const files = content.flatMap(({ path }) => (chosen(takes, path) && may(path) ? [path] : []));
  return sources.map(
    (s) =>
      files.filter((path) => (s.startsWith("!") ? !chosen([...takes, s], path) : chosen([s], path)))
        .length,
  );
}

/** The files `sources` name in the site's project, brought up to date first. `site`: who may read
 * them must be as many as who may read it. */
export async function corpusOf(
  ws: Workspace,
  site: Pick<SitePlace, "uri" | "project">,
  sources: readonly string[],
): Promise<Corpus> {
  const products = ws.requireFor(Products, undefined);
  await products.ready(site.project, [SPLIT]);
  const [content, rows, sites] = await Promise.all([
    products.rows<ContentRow>(site.project, CONTENT),
    products.rows<PiecesRow>(site.project, PIECES),
    sitesIn(ws, site.project),
  ]);
  const may = mayRead(ws, site, sites);
  const wanted = content.filter(({ path }) => chosen(sources, path) && may(path));
  const hashes = new Map(rows.map((r) => [r.path, r.value.hash]));
  const readable = wanted.filter((r) => hashes.has(r.path)).map((r) => r.path);
  const files = readable.slice(0, LIMITS.files);
  const key = hashOf(JSON.stringify([files.map((f) => [f, hashes.get(f)]), wanted.length]));
  const cache = keptOf(ws, site.project);
  const before = cache.corpora.get(site.uri);
  if (before?.key === key) return before;

  await eachOf(files, async (path) => {
    const hash = hashes.get(path) as string;
    if (cache.pieces.get(path)?.hash === hash) return;
    const pieces = (await products.pieces(site.project, path)) ?? [];
    const passages = pieces.map((piece) => ({
      path,
      piece,
      hash: hashOf(`${path}\n${piece.text}`),
    }));
    cache.pieces.set(path, { hash, passages });
  });
  for (const path of cache.pieces.keys()) if (!hashes.has(path)) cache.pieces.delete(path);
  let letters = 0;
  const taken = files.filter((path) => {
    letters += (cache.pieces.get(path)?.passages ?? []).reduce(
      (n, p) => n + p.piece.text.length,
      0,
    );
    return letters <= LIMITS.letters;
  });
  const read = new Set(taken);
  const passages = taken.flatMap((path) => cache.pieces.get(path)?.passages ?? []);
  const hashesOf = new Set(passages.map((p) => p.hash));
  const corpus: Corpus = {
    key,
    files: taken,
    unread: wanted.map((r) => r.path).filter((path) => !read.has(path)),
    tables: new Set(wanted.map((r) => r.path).filter((path) => TABLE.test(path))),
    passages,
    has: (passage) => hashesOf.has(passage),
    finder: new Finder(passages, (p) => `${p.path} ${p.piece.title} ${p.piece.text}`),
    stands({ path, section, quote }) {
      if (!read.has(path)) return false;
      const file = cache.pieces.get(path);
      if (!file) return false;
      file.plain ??= new Map();
      let text = file.plain.get(section);
      if (text === undefined) {
        const own = file.passages.filter((p) => p.piece.section === section);
        text = plain(own.map((p) => p.piece.text).join("\n"));
        file.plain.set(section, text);
      }
      const words = plain(quote);
      return words.length > 0 && text.includes(words);
    },
    heads({ path, section }) {
      const file = read.has(path) ? cache.pieces.get(path) : undefined;
      if (!file) return [];
      file.heads ??= new Map();
      let heads = file.heads.get(section);
      if (!heads) {
        heads = headsOf(
          file.passages.map((p) => p.piece),
          section,
        );
        file.heads.set(section, heads);
      }
      return heads;
    },
  };
  cache.corpora.set(site.uri, corpus);
  return corpus;
}
