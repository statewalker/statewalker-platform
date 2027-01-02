// What links to what among the notes: a step of the build fragment's chain keeps the links of each
// Markdown file as they are written (`LinksRow`), and follows the files' changes. Where a link leads
// is found when someone asks, among the files they may read: a file that comes or goes changes no
// row. When files move, the notes the mover may write get their links changed (`followMoves`).

import {
  Access,
  type CommandScope,
  type Ctx,
  childUri,
  Projects,
  provide,
  Settings,
  type Workspace,
  withCaller,
} from "@statewalker/core.sdk";
import { CONTENT, Products, Step } from "@statewalker/fragment.build/api";
import { isNote, nameOfNote, pathOf } from "@statewalker/system.files/addresses";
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
import { linksIn, Names, type Relink, relink, relinked } from "./markdown-links.js";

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

export type LinksRow = {
  /** One for each address on a line. */
  links: { href: string; wiki?: true; line: number; text: string }[];
  /** It has others, which are not kept. */
  more?: true;
};

/** The part of a line around `at`, short enough to list. */
export function excerpt(line: string, at: number): string {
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
    version: "3",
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
export const uriOf = (root: string, path: string) => childUri(root, path);

/** Whether the application keeps an index of links: it has the build fragment. */
export const indexed = (ws: Workspace) => ws.registry.has(Products.id);

interface Place {
  /** The mount's address ("resource://notes"). */
  root: string;
  /** Where the chain keeps what it knows of the file: a project's folder, or the mount, with its
   * names as they are. */
  uri: string;
  /** That folder in the mount; "" for the mount itself. */
  folder: string;
}

export async function placeOf(ws: Workspace, uri: string): Promise<Place & { path: string }> {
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
    : { root, uri: `${root}/${folder}`, folder, path };
}

/** The products as the runtime reads them: a member who has one folder of a project is refused the
 * project's. What `read` answers says what the caller may see of them. */
const productsOf = (ws: Workspace) => ws.requireFor(Products, undefined);

/** What the caller may do with the file at an address. */
function accessOf(ctx: CommandScope): (uri: string) => string {
  return ctx.caller ? ctx.workspace.require(Access).of({ caller: ctx.caller }) : () => "admin";
}

/** The files of `places` (of one mount) the caller sees, and their links; paths are the mount's.
 * `all` is every file, for what is written for everyone and never answered. */
export const read = (ctx: CommandScope, places: readonly Place[]) =>
  readRows<LinksRow>(ctx, places, LINKS_STEP, LINKS);

/** As `read`, with what `step` keeps in its `collection`. */
export async function readRows<T>(
  ctx: CommandScope,
  places: readonly Place[],
  step: string,
  collection: string,
) {
  const products = productsOf(ctx.workspace);
  const access = accessOf(ctx);
  const all: string[] = [];
  const rows = new Map<string, T>();
  for (const { uri, folder } of places) {
    await products.ready(uri, [step]);
    const at = (path: string) => (folder ? `${folder}/${path}` : path);
    const [content, kept] = await Promise.all([
      products.rows(uri, CONTENT),
      products.rows<T>(uri, collection),
    ]);
    for (const { path } of content) all.push(at(path));
    for (const { path, value } of kept) rows.set(at(path), value);
  }
  const root = places[0]?.root ?? "";
  const files = all.filter((path) => access(uriOf(root, path)) !== "hidden");
  const seen = new Set(files);
  for (const path of rows.keys()) if (!seen.has(path)) rows.delete(path);
  return { all, files, rows };
}

const watched = new WeakSet<Workspace>();
/** Announces from now on that the links and tags moved on: the open panels ask again. */
export function watchLinks(ctx: Pick<CommandScope, "workspace">) {
  const { workspace } = ctx;
  if (watched.has(workspace) || !indexed(workspace)) return;
  watched.add(workspace);
  let version = 0;
  productsOf(workspace).onChange(
    () => void workspace.publish(LinksChanged, { version: ++version }),
  );
}

/** Where a link of the note at `from` leads, among `files`. */
export function leads(files: readonly string[], root: string) {
  const names = new Names(files);
  return (link: LinksRow["links"][number], from: string) =>
    link.wiki ? names.find(link.href) : pathOf(link.href, from, root);
}

/** The links to the note at `uri`, and those in it. */
export async function linksOf(ctx: Ctx, uri: string) {
  const place = await placeOf(ctx.workspace, uri);
  const { root, path: note } = place;
  const { files, rows } = await read(ctx, [place]);
  const known = new Set(files);
  const led = leads(files, root);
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
      // one they may not see is refused: to them it is not there
      const { exists } = await ctx.runtime
        .run(StatFile, { uri: target })
        .catch(() => ({ exists: false }));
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
  create: (): FileMovesApi => ({ moved, settled }),
});

/** A file or folder that moved in the mount at `root`. */
interface Moved {
  root: string;
  from: string;
  to: string;
  /** The command that moved it, and for whom. */
  by: Ctx;
}

/** The moves of a runtime's files whose links are not followed yet, in the order they were made.
 * It outlives a workspace: installing a fragment replaces it, and the work goes on in the next. */
class Follow {
  scope: CommandScope | undefined;
  log: Moved[] = [];
  /** How many of them are followed. */
  done = 0;
  turn: Promise<void> = Promise.resolve();
  #started = new Set<() => void>();

  start(scope: CommandScope) {
    this.scope = scope;
    for (const go of this.#started) go();
    this.#started.clear();
    return () => {
      if (this.scope === scope) this.scope = undefined;
    };
  }

  /** What to act in now: while a workspace is replaced, the next one once it is there. */
  async live(): Promise<CommandScope> {
    if (!this.scope) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await new Promise<void>((resolve) => {
        timer = setTimeout(resolve, REPLACED);
        this.#started.add(resolve);
      });
      clearTimeout(timer);
    }
    if (!this.scope) throw new Error("the runtime stopped");
    return this.scope;
  }
}
// a runtime keeps its own `runtime` through all its workspaces
const follows = new WeakMap<object, Follow>();

/** Follows the moves of the runtime's files from now on; returns what stops it. */
export function followFrom(scope: CommandScope): () => void {
  const follow = follows.get(scope.runtime) ?? new Follow();
  follows.set(scope.runtime, follow);
  follows.set(scope.workspace, follow);
  return follow.start(scope);
}

/** How long a rename waits for the links (a large project's files are read first, once), and the
 * work for the next workspace; how often the files are read again while others move. */
export const following = { wait: 2000 };
const REPLACED = 30_000;
const READS = 10;

function moved({ from, to }: FileMove, ctx: Ctx): void {
  const { workspace } = ctx;
  if (!indexed(workspace)) return;
  const [old, now] = [workspace.resource(from), workspace.resource(to)];
  // links between projects are left: each project's notes lead inside it
  if (old.mount !== now.mount) return;
  follows
    .get(workspace)
    ?.log.push({ root: trim(now.mount.root), from: old.path, to: now.path, by: ctx });
}

/** Follows the moves made so far, one command's after another's, since each reads what the one
 * before wrote. Answers when it is done, or after `following.wait` while it goes on. */
async function settled({ workspace }: Ctx): Promise<void> {
  const follow = follows.get(workspace);
  if (!follow?.log.length) return;
  const goal = follow.log.length;
  follow.turn = follow.turn.then(async () => {
    const { log } = follow;
    while (follow.done < Math.min(goal, log.length)) {
      const by = log[follow.done]?.by;
      let end = follow.done + 1;
      while (end < log.length && log[end]?.by === by) end++;
      await followMoves(follow, follow.done, end, by?.caller).catch((e) =>
        console.error(`${ID}: the links did not follow the moved files:`, e),
      );
      follow.done = end;
    }
    if (follow.done < log.length) return;
    follow.log = [];
    follow.done = 0;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    follow.turn,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, following.wait);
    }),
  ]);
  clearTimeout(timer);
}

/** Where the file at `path` is after `moves`; one that another took the place of stays named as it
 * was: nothing is there any more. */
function after(moves: readonly Moved[], path: string): string {
  let now = path;
  for (const { from, to } of moves) {
    if (under(now, from)) now = to + now.slice(from.length);
    else if (under(now, to)) return path;
  }
  return now;
}
/** Where the file that is at `path` after `moves` was before them. */
const before = (moves: readonly Moved[], path: string) =>
  moves.reduceRight(
    (was, { from, to }) => (under(was, to) ? from + was.slice(to.length) : was),
    path,
  );

/** Changes the links of the notes that the moves `start` to `end` leave leading nowhere, those the
 * mover (`caller`) may write, and tells them how many. Files may have moved on since: what is found
 * is taken back to where it was right after these moves, and those that follow have their turn. */
async function followMoves(follow: Follow, start: number, end: number, caller?: string) {
  let changed = 0;
  let left = 0;
  for (const root of new Set(follow.log.slice(start, end).map((m) => m.root))) {
    const its = (from: number, to?: number) =>
      follow.log.slice(from, to).filter((m) => m.root === root);
    const mine = its(start, end);
    const found = await upToDate(follow, root, mine, end, caller);
    if (!found) return;
    const { all, files, rows, access, through } = found;
    const later = its(end, through);
    const then = (path: string) => before(later, path);
    const first = (path: string) => before(mine, then(path));
    // of the files the mover sees: what is written must not tell of the others
    const seen = new Set(files.map(first));
    const were = new Set<string>();
    for (const file of seen)
      for (let path = file; path && !were.has(path); path = folderOf(path)) were.add(path);
    const move = {
      root,
      moved: (path: string) => after(mine, path),
      had: (path: string) => were.has(path),
      sees: (path: string) => seen.has(path),
      whole: files.length < all.length,
      // a `[[name]]` means the same file for everyone
      before: new Names(all.map(first)),
      after: new Names(all.map(then)),
    };
    for (const [path, { links, more }] of rows) {
      const own: Relink = { ...move, from: first(path), to: then(path) };
      const due = links.some((link) => relinked(link.href, !!link.wiki, own) !== undefined);
      if (!due && !more) continue;
      const scope = await actingAs(follow, caller);
      const uri = uriOf(root, after(its(through), path));
      const writable = /^(write|admin)$/.test(access(uriOf(root, path)));
      const done = writable ? await rewrite(scope, uri, own).catch(() => undefined) : undefined;
      // one with more links than are kept may hold none to change
      if (done?.changed && !done.left) changed++;
      else if (due || done?.left) left++;
    }
  }
  if (!changed && !left) return;
  const { workspace, runtime } = await actingAs(follow, caller);
  const t = await workspace.requireFor(L10n, caller).translator(ID);
  const texts = [
    changed && t("links.updated", "Notes whose links were updated: {count}.", { count: changed }),
    left &&
      t("links.left", "Notes that could not be changed and keep the old link: {count}.", {
        count: left,
      }),
  ];
  // the mover's own pages alone: others may not see these notes
  const user = caller && runtime.principal({ caller }).user;
  workspace
    .requireFor(Workbench, caller)
    .notify(
      left ? "warning" : "info",
      texts.filter((text) => text).join(" "),
      user ? { user } : {},
    );
}

const actingAs = async (follow: Follow, caller: string | undefined) =>
  withCaller(await follow.live(), caller);

/** The files and links of the projects that `mine` touched, as they are after the first `through`
 * moves of the log: read again when files moved meanwhile, or the workspace was replaced. Nothing
 * when the setting is off. */
async function upToDate(
  follow: Follow,
  root: string,
  mine: readonly Moved[],
  end: number,
  caller: string | undefined,
) {
  for (let reads = 1; ; reads++) {
    const scope = await actingAs(follow, caller);
    const { workspace } = scope;
    const through = follow.log.length;
    const same = () => follow.scope?.workspace === workspace;
    try {
      const update = workspace.requireFor(Settings, caller).get(`${ID}/${UPDATE_LINKS}`);
      if ((await update) === false) return undefined;
      const later = follow.log.slice(end, through).filter((m) => m.root === root);
      const places = new Map<string, Place>();
      for (const path of mine.flatMap((m) => [m.from, m.to, after(later, m.to)])) {
        const place = await placeOf(workspace, uriOf(root, path));
        places.set(place.uri, place);
      }
      const found = await read(scope, [...places.values()]);
      if (same() && (follow.log.length === through || reads >= READS))
        return { ...found, access: accessOf(scope), through };
    } catch (e) {
      // the products of a workspace that is replaced answer with an error, or with what they have
      if (same() || reads >= READS) throw e;
    }
  }
}

/** Changes the links of the file at `uri`. Its text is read from the storage: what the runtime
 * holds of a file may be older than another program's change. */
async function rewrite(ctx: CommandScope, uri: string, move: Relink) {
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
