// What a link can lead to: the project's files, found by their names, and the headings of a note.
// The files are the member's own list (`FindFiles`), asked again when it is a few seconds old.

import type { PortableTextBlock } from "@portabletext/editor";
import type { InstanceContext } from "@statewalker/core.sdk/client";
import { fileIconName } from "@statewalker/core.ui.view-shadcn";
import {
  best,
  hrefTo,
  isNote,
  isPicture,
  nameOfNote,
  pathOf,
  placeAt,
  SHOWN,
  sectionIn,
  slugsOf,
  splitHref,
} from "@statewalker/system.files/addresses";
import { FindFiles, OpenResource, StatFile, WriteFile } from "@statewalker/system.files/api";
import { headingsOf, readDocument, withoutProperties } from "./document.js";
import { t } from "./i18n.js";

/** Something to link to. */
export interface Target {
  key: string;
  label: string;
  detail?: string;
  icon?: string;
  /** A note: among equals it comes before other files. */
  note?: boolean;
  href: string;
}

const FRESH = 5000;
/** The largest note read for its headings and its preview, in bytes. */
const MAX_READ = 2_000_000;
/** The most letters of a note drawn in a preview or inside another note: reading Markdown takes
 * time, and the page waits. */
const DRAWN = 10_000;
/** The most headings of a note offered, and the longest line one is read from. */
const HEADINGS = 500;
const LINE = 500;

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

interface Heading {
  level: number;
  label: string;
  /** Where its line starts in the text. */
  at: number;
}

/** The headings of a Markdown text, found by their lines: the rest of the text isn't read. */
export function headingsIn(text: string): Heading[] {
  const found: Heading[] = [];
  let at = 0;
  let fence = "";
  let before = "";
  for (const line of text.split("\n")) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? "";
    let source = "";
    if (fence) {
      if (mark.startsWith(fence) && !line.trim().slice(mark.length)) fence = "";
    } else if (mark) fence = mark;
    else if (/^ {0,3}#{1,6}[ \t]+\S/.test(line)) source = line;
    // a line underlined with = or -
    else if (/^ {0,3}(=+|-{2,})[ \t]*\r?$/.test(line) && before) source = `${before}\n${line}`;
    if (source && source.length <= LINE) {
      const heading = headingsOf(readDocument(source).blocks)[0];
      const from = source === line ? at : at - before.length - 1;
      if (heading) found.push({ level: heading.level, label: heading.label, at: from });
      if (found.length === HEADINGS) break;
    }
    before = !fence && !source && !mark && line.trim() ? line : "";
    at += line.length + 1;
  }
  return found;
}

/** What a link's address leads to in the project. */
export interface Place {
  uri: string;
  path: string;
  /** The heading's id after `#`. */
  part: string;
}

/** A note to show inside another, or its part under a heading. */
export interface Part {
  blocks: PortableTextBlock[];
  /** The heading's words, for a part. */
  label?: string;
  /** Whether the note goes on. */
  more: boolean;
}

export class Links {
  #context: InstanceContext;
  #uri: string;
  /** Whether links are written from the top of the project, not relative to the note. */
  #fromTop: boolean;
  /** The note's own blocks, as they are now. */
  #own: () => readonly PortableTextBlock[];
  #asked = 0;
  /** The note read last, for the next letters of a heading typed. */
  #note: { uri: string; at: number; text: Promise<string> } | undefined;
  /** The parts shown inside the note, each read once however often it stands there. */
  #parts = new Map<string, { uri: string; at: number; part: Promise<Part | undefined> }>();
  /** The last of the parts to be made into blocks: one after another. */
  #reading: Promise<unknown> = Promise.resolve();
  #project: Promise<{ root: string; paths: readonly string[] }> | undefined;

  constructor(
    context: InstanceContext,
    uri: string,
    fromTop: boolean,
    own: () => readonly PortableTextBlock[],
  ) {
    this.#context = context;
    this.#uri = uri;
    this.#fromTop = fromTop;
    this.#own = own;
  }

  /** The note's project: its address, and its files' paths. */
  project() {
    if (!this.#project || Date.now() - this.#asked > FRESH) {
      this.#asked = Date.now();
      const asked = this.#context.run(FindFiles.id, {}) as Promise<{
        projects: { uri: string; paths: string[] }[];
      }>;
      this.#project = asked.then(({ projects }) => {
        const own = projects
          .map(({ uri, paths }) => ({ root: uri.replace(/\/+$/, ""), paths }))
          .filter(({ root }) => this.#uri.startsWith(`${root}/`))
          .sort((a, b) => b.root.length - a.root.length)[0];
        return own ?? { root: this.#uri.split("/").slice(0, 3).join("/"), paths: [] };
      });
      // asked again next time, not in five seconds
      this.#project.catch(() => {
        this.#asked = 0;
      });
    }
    return this.#project;
  }

  async #here() {
    const { root, paths } = await this.project();
    const from = pathOf(this.#uri, "", root) ?? "";
    return { root, paths, from, to: (path: string) => hrefTo(path, from, this.#fromTop) };
  }

  /** What to link to for `query`: a note's or another file's name; after a `#`, its headings (the
   * note's own when no name stands before it). A name no note has is offered as a new one. */
  async targets(query: string): Promise<Target[]> {
    const { root, paths, from, to } = await this.#here();
    const cut = query.indexOf("#");
    if (cut >= 0) {
      const name = query.slice(0, cut).trim();
      const path = name ? best(name, notes(paths, to))[0]?.key : from;
      if (!path) return [];
      const labels =
        path === from
          ? headingsOf(this.#own()).map((h) => h.label)
          : headingsIn(await this.#text(uriOf(root, path))).map((h) => h.label);
      const slugs = slugsOf(labels);
      return best(
        query.slice(cut + 1),
        labels.map((label, i) => ({
          key: `${path}#${slugs[i]}`,
          label,
          ...(name ? { detail: nameOfNote(path) } : {}),
          icon: "list-tree",
          href: `${path === from ? "" : to(path)}#${encodeURIComponent(slugs[i] ?? "")}`,
        })),
      );
    }
    const name = query.trim();
    const all = [
      ...notes(paths, to).filter((note) => note.key !== from),
      ...paths.filter((path) => !isNote(path)).map((path) => file(path, to)),
    ];
    const found = best(name, all);
    const taken = paths.some(
      (path) => isNote(path) && nameOfNote(path).toLowerCase() === name.toLowerCase(),
    );
    if (!name || taken || /[\\/:*?"<>|]/.test(name)) return found;
    const path = `${folderOf(from) ? `${folderOf(from)}/` : ""}${name}.md`;
    const fresh = { detail: t("links.new", {}, "New note"), icon: "file-plus", href: to(path) };
    return [...found.slice(0, SHOWN - 1), { key: `+${path}`, label: name, ...fresh }];
  }

  /** What a note can show for `query`: the project's pictures, and its other notes; after a `#`, the
   * headings of one. */
  async shown(query: string): Promise<Target[]> {
    if (query.includes("#")) return query.trim().startsWith("#") ? [] : this.targets(query);
    const { paths, from, to } = await this.#here();
    const pictures = paths.filter(isPicture).map((path) => file(path, to));
    // the pictures first: a note is shown rarely, and has its name typed
    const others =
      query.trim() || !pictures.length ? notes(paths, to).filter((note) => note.key !== from) : [];
    return [...best(query, pictures), ...best(query, others)].slice(0, SHOWN);
  }

  /** The file a link leads to, written in the note at `base` (this one); undefined for the web, and
   * for a part of the note itself. */
  async placeOf(href: string, base = this.#uri): Promise<Place | undefined> {
    const { root } = await this.project();
    const path = pathOf(href, pathOf(base, "", root) ?? "", root);
    const [address, rest] = splitHref(href);
    // a document of another storage, as the source of an answer kept from a chat may be
    if (!path && /^resource:\/\/[^/]+\/./.test(address))
      return { path: nameIn(address), uri: address, part: partIn(rest) };
    if (!path) return undefined;
    return { path, uri: uriOf(root, path), part: partIn(rest) };
  }

  async exists(uri: string): Promise<boolean> {
    return ((await this.#context.run(StatFile.id, { uri })) as { exists: boolean }).exists;
  }

  /** The first blocks of the note at `uri`, or of its part under the heading `part`. */
  async preview(uri: string, part: string): Promise<PortableTextBlock[]> {
    const text = await this.#text(uri);
    return begin(partOf(text, part)?.text ?? text, DRAWN).blocks;
  }

  /** What is at `place`, to show inside a note; undefined when it isn't there. */
  part(place: Place): Promise<Part | undefined> {
    const key = `${place.uri}#${place.part}`;
    const known = this.#parts.get(key);
    if (known && Date.now() - known.at <= FRESH) return known.part;
    const part = this.#partAt(place);
    this.#parts.set(key, { uri: place.uri, at: Date.now(), part });
    return part;
  }

  async #partAt({ uri, part }: Place): Promise<Part | undefined> {
    if (!(await this.exists(uri))) return undefined;
    const text = await this.#text(uri);
    const read = this.#reading.then(async () => {
      // the page answers its member between two
      await new Promise((next) => setTimeout(next));
      const found = partOf(text, part);
      return found && { ...begin(found.text, DRAWN), ...(part ? { label: found.label } : {}) };
    });
    this.#reading = read.catch(() => undefined);
    return read;
  }

  /** The note at `uri` changed: it is read again. */
  forget(uri: string): void {
    if (this.#note?.uri === uri) this.#note = undefined;
    for (const [key, known] of this.#parts) if (known.uri === uri) this.#parts.delete(key);
  }

  /** Goes where a link of the note at `base` leads, one that is drawn and not edited. */
  async follow(href: string, base = this.#uri, newTab = false): Promise<void> {
    if (/^(https?:|mailto:)/i.test(href)) window.open(href, "_blank", "noopener,noreferrer");
    else if (href.startsWith("#")) await this.open(base, newTab, sectionIn(href));
    else {
      const place = await this.placeOf(href, base);
      if (place) await this.open(place.uri, newTab, sectionIn(href));
    }
  }

  /** The text of the note at `uri` without its properties; empty for one too large, or gone. */
  #text(uri: string): Promise<string> {
    if (this.#note?.uri !== uri || Date.now() - this.#note.at > FRESH)
      this.#note = { uri, at: Date.now(), text: this.#read(uri).catch(() => "") };
    return this.#note.text;
  }

  async #read(uri: string): Promise<string> {
    const { size } = (await this.#context.run(StatFile.id, { uri })) as { size?: number };
    if ((size ?? 0) > MAX_READ) return "";
    const bytes = await this.#context.content?.read(uri);
    return withoutProperties(new TextDecoder().decode(bytes?.subarray(0, MAX_READ)));
  }

  /** At its section or lines ("L4-L9"), in the note's own tab, whose Back returns to it, or in a new one. */
  async open(uri: string, newTab = false, section?: string): Promise<void> {
    const place = section ? { place: placeAt(section) } : {};
    if (this.#context.open) await this.#context.open(uri, { newTab, ...place });
    else await this.#context.run(OpenResource.id, { uri });
  }

  /** Makes the note a link names, unless someone did meanwhile, and opens it. */
  async create({ uri, path }: Place) {
    if (!(await this.exists(uri)))
      await this.#context.run(WriteFile.id, { uri, text: `# ${nameOfNote(path)}\n` });
    await this.open(uri);
  }
}

/** The text under the heading whose id is `part`, up to the next of its level; the whole without one. */
function partOf(text: string, part: string): { text: string; label?: string } | undefined {
  if (!part) return { text };
  const headings = headingsIn(text);
  const index = slugsOf(headings.map((h) => h.label)).indexOf(part);
  const heading = headings[index];
  if (!heading) return undefined;
  const next = headings.slice(index + 1).find((h) => h.level <= heading.level);
  return { text: text.slice(heading.at, next?.at), label: heading.label };
}

/** The blocks of the first `most` letters of a text, whole lines. */
function begin(text: string, most: number) {
  const more = text.length > most;
  const line = more ? text.lastIndexOf("\n", most) : -1;
  return { blocks: readDocument(more ? text.slice(0, line > 0 ? line : most) : text).blocks, more };
}

/** The id after `#` in what follows an address's path. */
export function partIn(rest: string): string {
  const at = rest.indexOf("#");
  if (at < 0) return "";
  try {
    return decodeURIComponent(rest.slice(at + 1));
  } catch {
    return rest.slice(at + 1);
  }
}

/** The name of the file at a whole address. */
function nameIn(address: string): string {
  const name = address.slice(address.lastIndexOf("/") + 1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

const uriOf = (root: string, path: string) =>
  `${root}/${path.replace(/[%#?]/g, encodeURIComponent)}`;

const notes = (paths: readonly string[], to: (path: string) => string): Target[] =>
  paths.filter(isNote).map((path) => ({ ...file(path, to), label: nameOfNote(path), note: true }));

function file(path: string, to: (path: string) => string): Target {
  const folder = folderOf(path);
  return {
    key: path,
    label: path.slice(path.lastIndexOf("/") + 1),
    ...(folder ? { detail: folder } : {}),
    icon: fileIconName(path),
    href: to(path),
  };
}
