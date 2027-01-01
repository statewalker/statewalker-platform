// An e-book (EPUB) as a document: its chapters in reading order, each a section, and one more for
// each heading in them. Read on every host, with no DOM, within bounds (fragment.compare's
// archive.ts and ./html.js): a file may be made to harm its reader.

import { type Archive, openArchive, TooLarge } from "@statewalker/fragment.compare/archive";
import type { ContentDocument } from "@statewalker/system.files/api";
import {
  blocksToMarkdown,
  decodeText,
  documentOf,
  MAX_TITLE,
  type SectionSource,
  sectionKeys,
  Unreadable,
} from "@statewalker/system.files/content";
import { Parser } from "htmlparser2";
import { Budget, blocksOf, type Item, itemsOf, textOf } from "./html.js";

/** An element of a part: its name without its prefix, and what is in it; or a text ("#text"). */
interface Node {
  name: string;
  attributes: Record<string, string>;
  text: string;
  children: Node[];
}

/** A part's XML as a tree; an empty one when there is no such part. */
function treeOf(archive: Archive, part: string, budget: Budget): Node {
  const root: Node = { name: "", attributes: {}, text: "", children: [] };
  const bytes = archive.read(part);
  if (!bytes) return root;
  const open = [root];
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        archive.tick();
        budget.tag(open.length);
        const node = { name: local(name), attributes, text: "", children: [] };
        open.at(-1)?.children.push(node);
        open.push(node);
      },
      ontext(text) {
        open.at(-1)?.children.push({ name: "#text", attributes: {}, text, children: [] });
      },
      onclosetag() {
        open.pop();
      },
    },
    { xmlMode: true },
  );
  parser.end(decodeText(bytes));
  return root;
}
const local = (name: string) => name.slice(name.indexOf(":") + 1);

function* inside(node: Node, name: string): Generator<Node> {
  for (const child of node.children) {
    if (child.name === name) yield child;
    yield* inside(child, name);
  }
}
const first = (node: Node, name: string): Node | undefined => {
  for (const found of inside(node, name)) return found;
  return undefined;
};
/** All a node says, the elements in it too, in one line. */
const said = (node: Node | undefined): string =>
  node
    ? [node.text, ...node.children.map(said)]
        .join(" ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, MAX_TITLE)
    : "";

/** The part an address in the part `from` names, and the place in it; none outside the book. */
function targetOf(
  href: string | undefined,
  from: string,
): { part: string; id: string } | undefined {
  if (!href || href.length > 2000 || /^[a-z][a-z0-9+.-]*:/i.test(href)) return undefined;
  const url = URL.parse(href, `http://book/${from.split("/").map(encodeURIComponent).join("/")}`);
  if (url?.host !== "book") return undefined;
  try {
    return {
      part: decodeURIComponent(url.pathname.slice(1)),
      id: decodeURIComponent(url.hash.slice(1)),
    };
  } catch {
    return undefined;
  }
}

/** Where a chapter or a part of one begins, as the table of contents says: by file, by the id of
 * an element in it ("" for the file itself). */
type Contents = Map<string, Map<string, { title: string; level: number }>>;

function contentsOf(
  archive: Archive,
  budget: Budget,
  nav: string | undefined,
  ncx: string | undefined,
): Contents {
  const contents: Contents = new Map();
  const add = (href: string | undefined, from: string, title: string, level: number) => {
    const at = targetOf(href, from);
    if (!at || !title) return;
    const own = contents.get(at.part) ?? new Map();
    if (!own.has(at.id)) own.set(at.id, { title, level: Math.min(level, 6) });
    contents.set(at.part, own);
  };
  if (nav) {
    const list = (ol: Node | undefined, level: number) => {
      for (const li of ol?.children ?? []) {
        const link = li.children.find((c) => c.name === "a");
        if (link) add(link.attributes.href, nav, said(link), level);
        list(
          li.children.find((c) => c.name === "ol"),
          level + 1,
        );
      }
    };
    for (const node of inside(treeOf(archive, nav, budget), "nav"))
      if (/\btoc\b/.test(node.attributes["epub:type"] ?? "")) list(first(node, "ol"), 1);
  }
  if (ncx && !contents.size) {
    const points = (node: Node | undefined, level: number) => {
      for (const point of node?.children ?? []) {
        if (point.name !== "navPoint") continue;
        const child = (name: string) => point.children.find((c) => c.name === name);
        add(child("content")?.attributes.src, ncx, said(child("navLabel")), level);
        points(point, level + 1);
      }
    };
    points(first(treeOf(archive, ncx, budget), "navMap"), 1);
  }
  return contents;
}

/** How far into a file its first heading may stand and still name the chapter: "Chapter 1" may be
 * written above it. */
const NEAR = 3;

/** The document in `bytes`; throws `Unreadable` when there is none to read. */
export function epubDocument(name: string, bytes: Uint8Array): ContentDocument {
  try {
    const archive = openArchive(bytes);
    if (!archive) throw new Unreadable("damaged");
    return read(name, archive);
  } catch (e) {
    if (e instanceof Unreadable) throw e;
    throw new Unreadable(e instanceof TooLarge ? "too-large" : "damaged");
  }
}

function read(name: string, archive: Archive): ContentDocument {
  const budget = new Budget();
  const root = first(treeOf(archive, "META-INF/container.xml", budget), "rootfile");
  const at = root?.attributes["full-path"];
  if (!at) throw new Unreadable("damaged");
  const book = treeOf(archive, at, budget);
  const parts = new Map<string, { part: string; type: string; nav: boolean }>();
  for (const { attributes } of inside(first(book, "manifest") ?? book, "item")) {
    const target = targetOf(attributes.href, at);
    if (target && attributes.id)
      parts.set(attributes.id, {
        part: target.part,
        type: attributes["media-type"] ?? "",
        nav: /\bnav\b/.test(attributes.properties ?? ""),
      });
  }
  const spine = first(book, "spine");
  if (!spine) throw new Unreadable("damaged");
  const all = [...parts.values()];
  const ncx = parts.get(spine.attributes.toc ?? "") ?? all.find(({ type }) => /dtbncx/.test(type));
  const contents = contentsOf(archive, budget, all.find((p) => p.nav)?.part, ncx?.part);
  const chapters = [
    ...new Set(
      spine.children.flatMap(({ attributes }) => {
        const its = parts.get(attributes.idref ?? "");
        // the table of contents says nothing the chapters do not
        return its && !its.nav && /html/.test(its.type) ? [its.part] : [];
      }),
    ),
  ];
  const encrypted = new Set<string>();
  for (const { attributes } of inside(
    treeOf(archive, "META-INF/encryption.xml", budget),
    "CipherReference",
  )) {
    // written from the top of the book; its fonts are often hidden so, and are no part of its text
    const target = targetOf(attributes.URI, "");
    if (target) encrypted.add(target.part);
  }
  if (chapters.some((part) => encrypted.has(part))) throw new Unreadable("protected");

  const nextKey = sectionKeys();
  const sections: SectionSource[] = [];
  const title = said(first(book, "title")) || name;
  let current = { key: "", title, level: 0, items: [] as Item[] };
  const close = () => {
    const { key, title, level, items } = current;
    if (!items.length) return;
    sections.push({
      key,
      title,
      level,
      place: {},
      blocks: (key) => blocksOf(items, key),
      markdown() {
        let n = 0;
        return blocksToMarkdown(blocksOf(items, () => `${n++}`));
      },
    });
  };
  const begin = (title: string, level: number) => {
    close();
    current = { key: nextKey(title), title, level, items: [] };
  };
  for (const part of chapters) {
    const bytes = archive.read(part);
    if (!bytes) continue;
    const own = contents.get(part);
    const items = itemsOf(decodeText(bytes), { budget, tick: archive.tick, parts: own });
    // (the contents may name a part that begins this early: it is not the whole file)
    const inner = new Set([...(own ?? [])].flatMap(([id, { title }]) => (id ? [title] : [])));
    const early = items
      .slice(0, NEAR)
      .findIndex(
        (i) => i.kind === "paragraph" && i.heading && !(own?.has("") && inner.has(textOf(i))),
      );
    const named = own?.get("");
    // a file with neither a heading nor a place in the contents goes on with the one before
    if (items.length && early > 0) {
      const heading = items[early];
      if (heading?.kind === "paragraph") begin(textOf(heading), heading.heading ?? 1);
    } else if (items.length && early < 0 && named) {
      begin(named.title, named.level);
      current.items.push({
        kind: "paragraph",
        spans: [{ text: named.title, marks: [] }],
        heading: named.level,
      });
    }
    items.forEach((item, i) => {
      if (item.kind === "paragraph" && item.heading && !(early > 0 && i === early))
        begin(textOf(item), item.heading);
      current.items.push(item);
    });
  }
  close();
  if (!sections.length) throw new Unreadable("no-text");
  return documentOf(sections);
}
