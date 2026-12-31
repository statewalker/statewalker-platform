// An Office file being changed: its parts, and those that are written anew. A part nobody writes
// keeps its bytes.

import { type Archive, openArchive } from "@statewalker/fragment.compare/archive";
import { Unreadable } from "@statewalker/system.files/content";
import { strFromU8, strToU8, type Zippable, zipSync } from "fflate";
import { escaped } from "./word/tree.js";

export const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
export const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
export const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
export const TYPES = "[Content_Types].xml";

/** The largest file changed: it is held three times over while it is. */
export const MAX_FILE = 50 * 1024 * 1024;
/** How long one file may take to read and change (ms), and how much is read of it. */
const LIMITS = { size: 256 * 1024 * 1024, parts: 10_000, time: 10_000, part: 48 * 1024 * 1024 };

const relsOf = (part: string) => {
  const at = part.lastIndexOf("/") + 1;
  return `${part.slice(0, at)}_rels/${part.slice(at)}.rels`;
};

/** The archive of the file `bytes` are, whose first part is `main`. */
export function archiveOf(bytes: Uint8Array, main: string): Archive {
  if (bytes.length > MAX_FILE) throw new Unreadable("too-large");
  const archive = openArchive(bytes, LIMITS);
  if (!archive?.names.includes(main)) throw new Unreadable("damaged");
  return archive;
}

export class OfficeFile {
  readonly main: string;
  readonly #archive: Archive;
  readonly #made = new Map<string, Uint8Array | string>();
  readonly #gone = new Set<string>();

  /** `main`: the part a reader begins with. */
  constructor(archive: Archive, main: string) {
    this.#archive = archive;
    this.main = main;
  }

  /** The file for the readers of its content: its parts as they are now. */
  get archive(): Archive {
    const { listed, tick } = this.#archive;
    return {
      names: [...new Set([...this.#archive.names, ...this.#made.keys()])]
        .filter((name) => !this.#gone.has(name))
        .sort(),
      listed,
      tick,
      read: (name) => {
        if (this.#gone.has(name)) return undefined;
        const made = this.#made.get(name);
        return typeof made === "string" ? strToU8(made) : (made ?? this.#archive.read(name));
      },
    };
  }

  /** Whether someone signed it: a change would break that. */
  get signed(): boolean {
    return this.#archive.names.some((part) => part.startsWith("_xmlsignatures/"));
  }

  has(name: string): boolean {
    return !this.#gone.has(name) && (this.#made.has(name) || this.#archive.names.includes(name));
  }

  tick = () => this.#archive.tick();

  /** A part's text; empty when there is none. */
  text(name: string): string {
    if (this.#gone.has(name)) return "";
    const made = this.#made.get(name);
    if (made !== undefined) return typeof made === "string" ? made : strFromU8(made);
    const bytes = this.#archive.read(name);
    if (!bytes) return "";
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      // another encoding could not be written back as it was
      throw new Unreadable("damaged");
    }
  }

  write(name: string, content: Uint8Array | string): void {
    this.#gone.delete(name);
    this.#made.set(name, content);
  }

  /** Puts `xml` last in the root element of a part, or first before what `before` finds. */
  append(name: string, xml: string, before?: RegExp): void {
    let text = this.text(name);
    if (!text && name.endsWith(".rels"))
      text = `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"></Relationships>`;
    // a root with nothing in it
    text = text.replace(/<([\w:]+)([^<>]*)\/>\s*$/, "<$1$2></$1>");
    const found = before ? text.search(before) : -1;
    const at = found < 0 ? text.lastIndexOf("</") : found;
    if (at < 0) throw new Unreadable("damaged");
    this.write(name, text.slice(0, at) + xml + text.slice(at));
  }

  /** Adds a part of a type; `write` gives it its text. */
  declare(name: string, type: string): void {
    this.append(TYPES, `<Override PartName="/${name}" ContentType="${type}"/>`);
  }

  /** A relationship of the main part: its id. */
  relate(type: string, target: string, external = false): string {
    const rels = relsOf(this.main);
    const text = this.text(rels);
    let n = 1;
    while (text.includes(`"rId${n}"`)) n++;
    this.append(
      rels,
      `<Relationship Id="rId${n}" Type="${OFFICE}/${type}" Target="${escaped(target)}"${external ? ' TargetMode="External"' : ""}/>`,
    );
    return `rId${n}`;
  }

  /** Takes out a part that only the main one names, beside it. */
  drop(name: string): void {
    if (!this.has(name)) return;
    this.#made.delete(name);
    this.#gone.add(name);
    const file = name.slice(name.lastIndexOf("/") + 1);
    const rels = relsOf(this.main);
    for (const [part, tag] of [
      [TYPES, /<Override\s[^<>]*\/>/g],
      [rels, /<Relationship\s[^<>]*\/>/g],
    ] as const) {
      const text = this.text(part);
      if (text)
        this.write(
          part,
          text.replace(tag, (all) =>
            all.includes(`/${file}"`) || all.includes(`"${file}"`) ? "" : all,
          ),
        );
    }
  }

  /** The file's bytes: the parts not written anew are those it had. */
  bytes(): Uint8Array {
    const parts: Zippable = Object.create(null);
    const had = this.#archive.listed.filter((name) => !name.endsWith("/"));
    for (const name of new Set([...had, ...this.#made.keys()])) {
      if (this.#gone.has(name)) continue;
      const made = this.#made.get(name);
      const bytes = typeof made === "string" ? strToU8(made) : (made ?? this.#archive.read(name));
      if (bytes) parts[name] = [bytes, { level: /\.(png|jpe?g|gif|zip)$/i.test(name) ? 0 : 6 }];
    }
    return zipSync(parts, { mtime: new Date(Date.UTC(1980, 0, 2)) });
  }
}
