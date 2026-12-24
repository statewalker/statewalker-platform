// What links to what among the notes: a step of the build fragment's chain keeps the links of each
// Markdown file as they are written (`LinksRow`), and follows the files' changes. Where a link leads
// is found when someone asks, among the files they may read: a file that comes or goes changes no
// row. When files move, the notes the mover may write get their links changed (`followMoves`).

import {
  Access,
  type CommandScope,
  type Ctx,
  Projects,
  provide,
  Settings,
  type Workspace,
} from "@statewalker/core.sdk";
import { CONTENT, Products, Step } from "@statewalker/fragment.build/api";
import {
  type FileMove,
  FileMoves,
  type FileMovesApi,
  ProjectFiles,
  StatFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { tryReadFile } from "@statewalker/webrun-files";
import { ID, type LinkPlace, LinksChanged, type NoteLink } from "./api.js";
import {
  isNote,
  linksIn,
  Names,
  nameOfNote,
  pathOf,
  type Relink,
  relink,
  relinked,
} from "./markdown-links.js";

/** The step, and the collection it writes: one row per note that has links, keyed by its path. */
export const LINKS_STEP = `${ID}/links`;
const LINKS = "note-links";
export const UPDATE_LINKS = "update-links";

/** The most links kept of a note, letters of a line shown with one, and letters kept of a note:
 * what every note holds is in memory at once when links are looked for. */
const MAX_LINKS = 500;
const MAX_TEXT = 240;
const MAX_KEPT = 50_000;
/** The most links answered of each kind. */
const MAX_PLACES = 200;
/** The most notes read to find a name in, and places answered. */
const MAX_READ = 1000;
const MAX_MENTIONS = 100;

type LinksRow = {
  /** One for each address on a line. */
  links: { href: string; wiki?: true; line: number; text: string }[];
  /** It has others, which are not kept. */
  more?: true;
};

/** The part of a line around `at`, short enough to list. */
function excerpt(line: string, at: number): string {
  const from = line.length <= MAX_TEXT ? 0 : Math.max(0, at - MAX_TEXT / 2);
  const cut = line.slice(from, from + MAX_TEXT).trim();
  return `${from ? "…" : ""}${cut}${from + MAX_TEXT < line.length ? "…" : ""}`;
}

/** The links of a section's text whose first line is `first`, in the order they are written. */
function* rowsOf(markdown: string, first: number): Generator<LinksRow["links"][number]> {
  let line = first;
  let start = 0;
  let end = markdown.indexOf("\n");
  for (const link of linksIn(markdown)) {
    while (end >= 0 && end < link.start) {
      line++;
      start = end + 1;
      end = markdown.indexOf("\n", start);
    }
    yield {
      href: link.href,
      ...(link.wiki && { wiki: true as const }),
      line,
      text: excerpt(markdown.slice(start, end < 0 ? undefined : end), link.start - start),
    };
  }
}

export const linksStep = provide(Step, {
  level: "workspace",
  create: () => ({
    id: LINKS_STEP,
    version: "2",
    builders: ({ sections }) => [
      {
        id: LINKS_STEP,
        inputs: [CONTENT],
        outputs: [LINKS],
        async run(ctx) {
          const path = String(ctx.key);
          await ctx.get(CONTENT, path);
          if (!isNote(path)) return;
          const row: LinksRow = { links: [] };
          let kept = 0;
          let line = 0;
          const onLine = new Set<string>();
          reading: for (const { markdown, place } of (await sections(path)) ?? [])
            for (const link of rowsOf(markdown, place.startLine ?? 1)) {
              if (link.line !== line) onLine.clear();
              line = link.line;
              const as = `${link.wiki ? "[" : "("}${link.href}`;
              if (onLine.has(as)) continue;
              onLine.add(as);
              kept += link.href.length + link.text.length;
              if (row.links.length >= MAX_LINKS || kept > MAX_KEPT) {
                row.more = true;
                break reading;
              }
              row.links.push(link);
            }
          if (row.links.length || row.more) ctx.emit(LINKS, path, row);
        },
      },
    ],
  }),
});

// ---- reading it ----

const trim = (uri: string) => uri.replace(/\/+$/, "");
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const under = (path: string, folder: string) =>
  !folder || path === folder || path.startsWith(`${folder}/`);
/** The address of a file of the mount at `root`, named as it is: what an address reads otherwise is escaped. */
const uriOf = (root: string, path: string) =>
  `${root}/${path.replace(/[%#?]/g, encodeURIComponent)}`;

/** Whether the application keeps an index of links: it has the build fragment. */
export const indexed = (ws: Workspace) => ws.registry.has(Products.id);

interface Place {
  /** The mount's address ("resource://notes"). */
  root: string;
  /** Where the chain keeps what it knows of the file: a project's folder, or the mount. */
  uri: string;
  /** That folder in the mount; "" for the mount itself. */
  folder: string;
}

async function placeOf(ws: Workspace, uri: string): Promise<Place & { path: string }> {
  const { mount, path } = ws.resource(uri);
  const root = trim(mount.root);
  const projects = ws.registry.has(Projects.id) ? await ws.require(Projects).list({}) : [];
  const folder = projects
    .map((p) => trim(p.uri))
    .filter((p) => p.startsWith(`${root}/`))
    .map((p) => ws.resource(p).path)
    .filter((p) => under(path, p))
    .sort((a, b) => b.length - a.length)[0];
  return folder === undefined
    ? { root, uri: root, folder: "", path }
    : { root, uri: uriOf(root, folder), folder, path };
}

/** The products as the runtime reads them: a member who has one folder of a project is refused the
 * project's. What `read` answers says what the caller may see of them. */
const productsOf = (ws: Workspace) => ws.requireFor(Products, undefined);

/** What the caller may do with the file at an address. */
function accessOf(ctx: Ctx): (uri: string) => string {
  return ctx.caller ? ctx.workspace.require(Access).of({ caller: ctx.caller }) : () => "admin";
}

/** The files of `places` (of one mount) the caller sees, and their links; paths are the mount's.
 * `all` is every file, for what is written for everyone and never answered. */
async function read(ctx: Ctx, places: readonly Place[]) {
  const products = productsOf(ctx.workspace);
  const access = accessOf(ctx);
  const all: string[] = [];
  const rows = new Map<string, LinksRow>();
  for (const { uri, folder } of places) {
    await products.ready(uri, [LINKS_STEP]);
    const at = (path: string) => (folder ? `${folder}/${path}` : path);
    const [content, links] = await Promise.all([
      products.rows(uri, CONTENT),
      products.rows<LinksRow>(uri, LINKS),
    ]);
    for (const { path } of content) all.push(at(path));
    for (const { path, value } of links) rows.set(at(path), value);
  }
  const root = places[0]?.root ?? "";
  const files = all.filter((path) => access(uriOf(root, path)) !== "hidden");
  const seen = new Set(files);
  for (const path of rows.keys()) if (!seen.has(path)) rows.delete(path);
  return { all, files, rows };
}

const watched = new WeakSet<Workspace>();
/** Announces from now on that the links moved on: the open Links views ask again. */
export function watchLinks(ctx: Pick<CommandScope, "workspace">) {
  const { workspace } = ctx;
  if (watched.has(workspace) || !indexed(workspace)) return;
  watched.add(workspace);
  let version = 0;
  productsOf(workspace).onChange(
    () => void workspace.publish(LinksChanged, { version: ++version }),
  );
}

/** The links to the note at `uri`, and those in it. */
export async function linksOf(ctx: Ctx, uri: string) {
  const place = await placeOf(ctx.workspace, uri);
  const { root, path: note } = place;
  const { files, rows } = await read(ctx, [place]);
  const names = new Names(files);
  const known = new Set(files);
  const led = (link: LinksRow["links"][number], from: string) =>
    link.wiki ? names.find(link.href) : pathOf(link.href, from, root);
  let more = false;
  const backlinks: LinkPlace[] = [];
  search: for (const [from, { links }] of rows)
    if (from !== note)
      for (const link of links) {
        if (led(link, from) !== note) continue;
        if (backlinks.length >= MAX_PLACES) {
          more = true;
          break search;
        }
        backlinks.push({ uri: uriOf(root, from), line: link.line, text: link.text });
      }
  const own = rows.get(note);
  if (own?.more) more = true;
  const links: NoteLink[] = [];
  const unknown = new Map<string, NoteLink[]>();
  for (const link of own?.links ?? []) {
    const { href, line, text } = link;
    const path = led(link, note);
    if (path === note || (!path && href.startsWith("#"))) continue;
    if (links.length >= MAX_PLACES) {
      more = true;
      break;
    }
    const target = path && uriOf(root, path);
    const found = {
      href,
      line,
      text,
      ...(target && { uri: target }),
      exists: !!path && known.has(path),
    };
    links.push(found);
    if (target && !found.exists) unknown.set(target, [...(unknown.get(target) ?? []), found]);
  }
  // the chain leaves some files out (those of dot folders), and holds no folder
  await Promise.all(
    [...unknown].map(async ([target, its]) => {
      const { exists } = (await ctx.runtime.run(StatFile, { uri: target })) as { exists: boolean };
      for (const link of its) link.exists = exists;
    }),
  );
  return { backlinks, links, more };
}

const WORD = /[\p{L}\p{N}_]/u;
/** Where `name` stands as whole words in `line`, outside its links; -1 for nowhere. */
function mentionIn(line: string, name: string): number {
  const low = line.toLowerCase();
  let at = low.indexOf(name);
  if (at < 0) return -1;
  // a link's words are in it, and its address
  const plain = low.replace(/!?\[[^[\]]*\](?:\([^()]*\))?|\[\[[^[\]]*\]\]|`[^`]*`/g, (s) =>
    " ".repeat(s.length),
  );
  for (at = plain.indexOf(name); at >= 0; at = plain.indexOf(name, at + 1)) {
    const before = plain[at - 1] ?? "";
    const after = plain[at + name.length] ?? "";
    if (!WORD.test(before) && !WORD.test(after)) return at;
  }
  return -1;
}

/** The lines of other notes that name the note at `uri` without a link. */
export async function mentionsOf(ctx: Ctx, uri: string) {
  const place = await placeOf(ctx.workspace, uri);
  const { root, path: note, folder } = place;
  const { files } = await read(ctx, [place]);
  const name = nameOfNote(note).toLowerCase();
  const mentions: LinkPlace[] = [];
  const notes = files.filter((path) => path !== note && isNote(path));
  let more = notes.length > MAX_READ;
  const products = productsOf(ctx.workspace);
  search: for (const path of name ? notes.slice(0, MAX_READ) : [])
    for (const { markdown, place: at } of (await products.sections(
      place.uri,
      folder ? path.slice(folder.length + 1) : path,
    )) ?? []) {
      if (!markdown.toLowerCase().includes(name)) continue;
      for (const [i, line] of markdown.split("\n").entries()) {
        const found = mentionIn(line, name);
        if (found < 0) continue;
        if (mentions.length >= MAX_MENTIONS) {
          more = true;
          break search;
        }
        mentions.push({
          uri: uriOf(root, path),
          line: (at.startLine ?? 1) + i,
          text: excerpt(line, found),
        });
      }
    }
  return { mentions, more };
}

// ---- when files move ----

export const noteMoves = provide(FileMoves, {
  level: "workspace",
  create: (workspace): FileMovesApi => ({
    moved: (moves, ctx) => inTurn(workspace, () => followMoves(moves, ctx)),
  }),
});

/** How long a rename waits for the links: a large project's files are read first, once. */
const WAIT = 2000;
const turns = new WeakMap<Workspace, Promise<void>>();
/** Does `work` after what was asked before it, since each reads what the one before wrote. Answers
 * when it is done, or after `WAIT` while it goes on. */
async function inTurn(workspace: Workspace, work: () => Promise<void>): Promise<void> {
  const turn = (turns.get(workspace) ?? Promise.resolve())
    .then(work)
    .catch((e) => console.error(`${ID}: the links did not follow the moved files:`, e));
  turns.set(workspace, turn);
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    turn,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, WAIT);
    }),
  ]);
  clearTimeout(timer);
}

/** Changes the links of the notes that `moves` leave leading nowhere, those the mover may write,
 * and tells them how many. */
async function followMoves(moves: readonly FileMove[], ctx: Ctx): Promise<void> {
  const { workspace } = ctx;
  if (!indexed(workspace)) return;
  if ((await ctx.get(Settings).get(`${ID}/${UPDATE_LINKS}`)) === false) return;
  // links between projects are left: each project's notes lead inside it
  const byRoot = new Map<string, { from: string; to: string }[]>();
  const places = new Map<string, Place>();
  for (const { from, to } of moves) {
    const [old, now] = [await placeOf(workspace, from), await placeOf(workspace, to)];
    if (old.root !== now.root) continue;
    for (const place of [old, now]) places.set(place.uri, place);
    // a file that a later one took the place of is gone
    const its = (byRoot.get(now.root) ?? []).filter((p) => !under(p.to, now.path));
    byRoot.set(now.root, [...its, { from: old.path, to: now.path }]);
  }
  let changed = 0;
  let left = 0;
  const access = accessOf(ctx);
  for (const [root, pairs] of byRoot) {
    const { all, files, rows } = await read(
      ctx,
      [...places.values()].filter((p) => p.root === root),
    );
    const move = (path: string, side: "from" | "to") => {
      const other = side === "from" ? "to" : "from";
      const pair = pairs.findLast((p) => under(path, p[side]));
      return pair ? pair[other] + path.slice(pair[side].length) : path;
    };
    // of the files the mover sees: whether a link changed would tell of the others
    const were = new Set<string>();
    for (const file of files)
      for (let path = move(file, "to"); path && !were.has(path); path = folderOf(path))
        were.add(path);
    // a `[[name]]` means the same file for everyone
    const names = {
      root,
      moved: (path: string) => move(path, "from"),
      had: (path: string) => were.has(path) || pairs.some((p) => under(path, p.from)),
      before: new Names(all.map((path) => move(path, "to"))),
      after: new Names(all),
    };
    for (const [path, { links, more }] of rows) {
      const its: Relink = { ...names, from: move(path, "to"), to: path };
      if (its.from !== path) await findOthers(ctx, root, links, its.from, were);
      const found = links.some((link) => relinked(link.href, !!link.wiki, its) !== undefined);
      if (!found && !more) continue;
      const uri = uriOf(root, path);
      const writable = access(uri) === "write" || access(uri) === "admin";
      const done = writable ? await rewrite(ctx, uri, its).catch(() => undefined) : undefined;
      // one with more links than are kept may hold none to change
      if (!done || done.left || (found && !done.changed)) left += found || done?.left ? 1 : 0;
      else if (done.changed) changed++;
    }
  }
  if (!changed && !left) return;
  const t = await ctx.get(L10n).translator(ID);
  const texts = [
    changed && t("links.updated", "Notes whose links were updated: {count}.", { count: changed }),
    left &&
      t("links.left", "Notes that could not be changed and keep the old link: {count}.", {
        count: left,
      }),
  ];
  // the notes are named by no one else's pages: others may not see them
  const user = ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).user;
  ctx
    .get(Workbench)
    .notify(
      left ? "warning" : "info",
      texts.filter((text) => text).join(" "),
      user ? { user } : {},
    );
}

/** Adds to `places` where a moved note's links led that the chain doesn't hold (a file of a dot
 * folder, an empty folder) and the mover sees. */
async function findOthers(
  ctx: Ctx,
  root: string,
  links: LinksRow["links"],
  from: string,
  places: Set<string>,
) {
  const unknown = new Set<string>();
  for (const { href, wiki } of links) {
    const path = wiki ? undefined : pathOf(href, from, root);
    if (path && !places.has(path) && unknown.size < MAX_PLACES) unknown.add(path);
  }
  await Promise.all(
    [...unknown].map(async (path) => {
      const at = { uri: uriOf(root, path) };
      const found = await ctx.runtime.run(StatFile, at).catch(() => ({ exists: false }));
      if (found.exists) places.add(path);
    }),
  );
}

/** Changes the links of the file at `uri`. Its text is read from the storage: what the runtime
 * holds of a file may be older than another program's change. */
async function rewrite(ctx: Ctx, uri: string, move: Relink) {
  const { mount, path } = ctx.workspace.resource(uri);
  const project = mount.require(ProjectFiles);
  const files = ctx.caller ? project.as(ctx.caller) : project.files;
  const bytes = await tryReadFile(files, `/${path}`);
  if (!bytes) return undefined;
  // one in another encoding is not written back: it would be damaged
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const done = relink(text, move);
  if (done.changed) await ctx.runtime.run(WriteFile, { uri, text: done.text });
  return done;
}
