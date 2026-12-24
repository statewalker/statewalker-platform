// What links to what among the notes: a step of the build fragment's chain keeps the links of each
// Markdown file as they are written (`LinksRow`), and follows the files' changes. Where a link leads
// is found when someone asks, among the files they may read: a file that comes or goes changes no
// row. When files move, the notes the mover may write get their links changed (`followMoves`).

import {
  Access,
  type CommandScope,
  type Ctx,
  fromBase64,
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
  ReadFile,
  StatFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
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

/** The most links kept of a note, and letters of a line shown with one. */
const MAX_LINKS = 2000;
const MAX_TEXT = 240;
/** The most notes read to find a name in, and places answered. */
const MAX_READ = 1000;
const MAX_MENTIONS = 100;

interface LinksRow {
  links: { href: string; wiki?: true; line: number; text: string }[];
}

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
    version: "1",
    builders: ({ sections }) => [
      {
        id: LINKS_STEP,
        inputs: [CONTENT],
        outputs: [LINKS],
        async run(ctx) {
          const path = String(ctx.key);
          await ctx.get(CONTENT, path);
          if (!isNote(path)) return;
          const links: LinksRow["links"] = [];
          reading: for (const { markdown, place } of (await sections(path)) ?? [])
            for (const link of rowsOf(markdown, place.startLine ?? 1))
              if (links.push(link) >= MAX_LINKS) break reading;
          if (links.length) ctx.emit(LINKS, path, { links });
        },
      },
    ],
  }),
});

// ---- reading it ----

const trim = (uri: string) => uri.replace(/\/+$/, "");
const under = (path: string, folder: string) =>
  !folder || path === folder || path.startsWith(`${folder}/`);
/** The address of a file named as it is: what an address reads otherwise is escaped. */
const uriOf = (project: string, path: string) =>
  `resource://${project}/${path.replace(/[%#?]/g, encodeURIComponent)}`;

/** Whether the application keeps an index of links: it has the build fragment. */
export const indexed = (ws: Workspace) => ws.registry.has(Products.id);

interface Place {
  /** The mount's name: the project of an address. */
  project: string;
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
    ? { project: mount.name, uri: root, folder: "", path }
    : { project: mount.name, uri: uriOf(mount.name, folder), folder, path };
}

/** The files of `places` (of one mount) the caller sees, and their links; paths are the mount's. */
async function read(ctx: Ctx, places: readonly Place[]) {
  const products = ctx.get(Products);
  const files: string[] = [];
  const rows = new Map<string, LinksRow["links"]>();
  for (const { uri, folder } of places) {
    await products.ready(uri, [LINKS_STEP]);
    const at = (path: string) => (folder ? `${folder}/${path}` : path);
    const [content, links] = await Promise.all([
      products.rows(uri, CONTENT),
      products.rows<LinksRow>(uri, LINKS),
    ]);
    for (const { path } of content) files.push(at(path));
    for (const { path, value } of links) rows.set(at(path), value.links);
  }
  return { files, rows };
}

const watched = new WeakSet<Workspace>();
/** Announces from now on that the links moved on: the open Links views ask again. */
export function watchLinks(ctx: Pick<CommandScope, "workspace">) {
  const { workspace } = ctx;
  if (watched.has(workspace) || !indexed(workspace)) return;
  watched.add(workspace);
  let version = 0;
  workspace
    .requireFor(Products, undefined)
    .onChange(() => void workspace.publish(LinksChanged, { version: ++version }));
}

/** The links to the note at `uri`, and those in it. */
export async function linksOf(ctx: Ctx, uri: string) {
  const place = await placeOf(ctx.workspace, uri);
  const { project, path: note } = place;
  const { files, rows } = await read(ctx, [place]);
  const names = new Names(files);
  const known = new Set(files);
  const led = (link: LinksRow["links"][number], from: string) =>
    link.wiki ? names.find(link.href) : pathOf(link.href, from, project);
  const backlinks: LinkPlace[] = [];
  for (const [from, links] of rows)
    if (from !== note)
      for (const link of links)
        if (led(link, from) === note)
          backlinks.push({ uri: uriOf(project, from), line: link.line, text: link.text });
  const links: NoteLink[] = [];
  for (const link of rows.get(note) ?? []) {
    const { href, line, text } = link;
    const path = led(link, note);
    if (path === note || (!path && href.startsWith("#"))) continue;
    const target = path && uriOf(project, path);
    // the chain leaves some files out (those of dot folders), and holds no folder
    const exists =
      !!target &&
      (known.has(path) ||
        ((await ctx.runtime.run(StatFile, { uri: target })) as { exists: boolean }).exists);
    links.push({ href, line, text, ...(target && { uri: target }), exists });
  }
  return { backlinks, links };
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
  const { project, path: note, folder } = place;
  const { files } = await read(ctx, [place]);
  const name = nameOfNote(note).toLowerCase();
  const mentions: LinkPlace[] = [];
  const notes = files.filter((path) => path !== note && isNote(path));
  let more = notes.length > MAX_READ;
  const products = ctx.get(Products);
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
          uri: uriOf(project, path),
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
  create: (): FileMovesApi => ({ moved: followMoves }),
});

/** Changes the links of the notes that `moves` leave leading nowhere, those the mover may write,
 * and tells them how many. */
async function followMoves(moves: readonly FileMove[], ctx: Ctx): Promise<void> {
  const { workspace } = ctx;
  if (!indexed(workspace)) return;
  if ((await ctx.get(Settings).get(`${ID}/${UPDATE_LINKS}`)) === false) return;
  // links between projects are left: each project's notes lead inside it
  const byProject = new Map<string, { from: string; to: string }[]>();
  const places = new Map<string, Place>();
  for (const { from, to } of moves) {
    const [old, now] = [await placeOf(workspace, from), await placeOf(workspace, to)];
    if (old.project !== now.project) continue;
    for (const place of [old, now]) places.set(place.uri, place);
    const its = byProject.get(now.project) ?? [];
    byProject.set(now.project, [...its, { from: old.path, to: now.path }]);
  }
  let changed = 0;
  let left = 0;
  for (const [project, pairs] of byProject) {
    const { files, rows } = await read(
      ctx,
      [...places.values()].filter((p) => p.project === project),
    );
    const move = (path: string, side: "from" | "to") => {
      const other = side === "from" ? "to" : "from";
      const pair = pairs.find((p) => under(path, p[side]));
      return pair ? pair[other] + path.slice(pair[side].length) : path;
    };
    const names = {
      project,
      moved: (path: string) => move(path, "from"),
      before: new Names(files.map((path) => move(path, "to"))),
      after: new Names(files),
    };
    const access = workspace.require(Access).of(ctx.caller ? { caller: ctx.caller } : {});
    for (const [path, links] of rows) {
      const its: Relink = { ...names, from: move(path, "to"), to: path };
      if (!links.some((link) => relinked(link.href, !!link.wiki, its) !== undefined)) continue;
      const uri = uriOf(project, path);
      const writable = !ctx.caller || ["write", "admin"].includes(access(uri));
      const done = writable && (await rewrite(ctx, uri, its).catch(() => undefined));
      if (done === undefined || !writable) left++;
      else if (done) changed++;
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
  ctx.get(Workbench).notify(left ? "warning" : "info", texts.filter((text) => text).join(" "));
}

/** Whether the file at `uri` was changed. Its text is taken as it is now, not as it was indexed. */
async function rewrite(ctx: Ctx, uri: string, move: Relink): Promise<boolean> {
  const { base64 } = await ctx.runtime.run(ReadFile, { uri, encoding: "base64" });
  // one in another encoding is not written back: it would be damaged
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    fromBase64(base64 ?? ""),
  );
  const { text: next, changed } = relink(text, move);
  if (changed) await ctx.runtime.run(WriteFile, { uri, text: next });
  return changed > 0;
}
