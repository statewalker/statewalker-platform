// The XML of a document's parts, read tag by tag, once, with no DOM, on every host. The parts are
// untrusted (archive.ts): the time spent on them and the text made of them are bounded, and no
// pattern looks for a closing tag that may not be there.

import { strFromU8 } from "fflate";
import { MAX_TEXT } from "./api.js";
import { type Archive, TooLarge } from "./archive.js";

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export function decode(text: string): string {
  // no longer than what is shown: a pattern keeps all it finds in a text at once
  if (text.length > MAX_TEXT) throw new TooLarge();
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    if (name) return NAMED[name] ?? all;
    const code = hex ? Number.parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

export interface Tag {
  /** The element's name with its prefix (`w:p`), and without (`p`). */
  name: string;
  local: string;
  /** All between `<` and `>`. */
  tag: string;
  opens: boolean;
  closes: boolean;
  /** The text up to the next tag, still escaped. */
  words: string;
  /** Where its `<` is in the part's text. */
  at: number;
}

/** The tags of a part, in order: an empty element's opens and closes. The document's time is looked
 * at all along, so nothing a reader does with a tag can hold the host for long. */
export function* tagsOf({ read, tick }: Archive, part: string): Generator<Tag> {
  const bytes = read(part);
  const xml = bytes ? strFromU8(bytes) : "";
  let at = xml.indexOf("<");
  let looked = 0;
  for (let count = 0; at >= 0; count++) {
    if (count % 16 === 0 || at - looked > 65_536) {
      looked = at;
      tick();
    }
    const end = xml.indexOf(">", at);
    if (end < 0) return;
    const next = xml.indexOf("<", end);
    const tag = xml.slice(at + 1, end);
    const name = /^\/?([^\s/>]*)/.exec(tag)?.[1] ?? "";
    const ending = tag.startsWith("/");
    yield {
      name,
      local: name.slice(name.indexOf(":") + 1),
      tag,
      opens: !ending,
      closes: ending || tag.endsWith("/"),
      words: xml.slice(end + 1, next < 0 ? undefined : next),
      at,
    };
    at = next;
  }
}

export const attribute = (tag: string, name: string) => {
  const found = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  return found === undefined ? undefined : decode(found);
};

/** The longest path of a part, or address: a longer one names none. */
const MAX_PATH = 1000;

/** The targets of a part's relationships, by id, as paths in the archive. */
export function targets(archive: Archive, part: string): Map<string, string> {
  const at = part.lastIndexOf("/");
  const folder = part.slice(0, at);
  const found = new Map<string, string>();
  for (const { local, tag } of tagsOf(archive, `${folder}/_rels/${part.slice(at + 1)}.rels`)) {
    // a link to a page is no part, and may be no address at all
    if (local !== "Relationship" || attribute(tag, "TargetMode") === "External") continue;
    const target = attribute(tag, "Target") ?? "";
    if (target.length > MAX_PATH) continue;
    // each path begins with the folder, however short its target
    archive.tick(folder.length + target.length);
    const path = [];
    for (const step of (target.startsWith("/") ? target : `${folder}/${target}`).split("/"))
      if (step === "..") path.pop();
      else if (step && step !== ".") path.push(step);
    found.set(attribute(tag, "Id") ?? "", path.join("/"));
  }
  return found;
}

/** The addresses a part links to outside the document, by id. */
export function links(archive: Archive, part: string): Map<string, string> {
  const at = part.lastIndexOf("/");
  const found = new Map<string, string>();
  const rels = `${part.slice(0, at)}/_rels/${part.slice(at + 1)}.rels`;
  for (const { local, tag } of tagsOf(archive, rels)) {
    if (local !== "Relationship" || attribute(tag, "TargetMode") !== "External") continue;
    const target = attribute(tag, "Target") ?? "";
    if (target.length <= MAX_PATH) found.set(attribute(tag, "Id") ?? "", target);
  }
  return found;
}
