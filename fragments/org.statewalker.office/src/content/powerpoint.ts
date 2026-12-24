// A PowerPoint presentation's content: a section for each slide in the order they are shown, under
// its title, with its tables, and its notes as a quote.

import {
  attribute,
  decode,
  links as linksOf,
  tagsOf,
  targets,
} from "@statewalker/fragment.compare/xml";
import type { ContentDocument } from "@statewalker/system.files/api";
import { documentOf } from "@statewalker/system.files/content";
import {
  type Item,
  linkOf,
  marked,
  type Paragraph,
  Paragraphs,
  type Source,
  Tables,
} from "./model.js";
import { slideSections } from "./slides.js";

const on = (value: string | undefined) => value === "1" || value === "true";

/** What a slide or its notes hold: the title apart. `only`, the kind of placeholder that is read. */
function read(source: Source, part: string, only?: string): { title: Paragraph[]; items: Item[] } {
  const { archive, budget } = source;
  const title: Paragraph[] = [];
  const items: Item[] = [];
  const paragraphs = new Paragraphs(budget);
  const tables = new Tables(budget);
  const links = linksOf(archive, part);
  let skipped = 0;
  /** The kind of placeholder a shape is ("title", "body"), "" for another shape. */
  let kind = "";
  let marks: string[] = [];
  let href: string | undefined;
  for (const { name, tag, opens, closes, words } of tagsOf(archive, part)) {
    if (name === "mc:Fallback" && opens !== closes)
      skipped = Math.max(0, skipped + (opens ? 1 : -1));
    if (skipped) continue;
    if (name === "p:sp") kind = "";
    else if (name === "p:ph" && opens) kind = attribute(tag, "type") ?? "body";
    else if (name === "a:tbl") {
      if (opens) tables.start();
      if (closes) {
        const table = tables.end();
        if (table) items.push(table);
      }
    } else if (name === "a:tr" && opens) tables.row();
    else if (name === "a:tc") {
      if (opens) tables.cell();
      if (closes) tables.endCell();
    } else if (name === "a:p") {
      if (opens) paragraphs.start();
      if (closes) {
        const p = paragraphs.end();
        // a slide's number, its date and its footer say nothing of it
        if (!p || /^(sldNum|dt|ftr|hdr|sldImg)$/.test(kind) || (only && kind !== only)) continue;
        if (tables.put(p)) continue;
        if (/^(title|ctrTitle)$/.test(kind)) title.push(p);
        else items.push(p);
      }
    } else if (!paragraphs.now) continue;
    else if (name === "a:r" || name === "a:fld") {
      marks = [];
      href = undefined;
    } else if (!opens) continue;
    else if (name === "a:rPr") {
      if (on(attribute(tag, "b"))) marks = marked(marks, "strong");
      if (on(attribute(tag, "i"))) marks = marked(marks, "em");
    } else if (name === "a:hlinkClick") href = linkOf(links.get(attribute(tag, "r:id") ?? ""));
    else if (name === "a:t") paragraphs.add(decode(words), marks, href);
    else if (name === "a:br") paragraphs.add("\n");
  }
  return { title, items };
}

export function powerpoint(source: Source): ContentDocument | undefined {
  const { archive } = source;
  const paths = targets(archive, "ppt/presentation.xml");
  const slides = [];
  for (const { local, opens, tag } of tagsOf(archive, "ppt/presentation.xml")) {
    if (local !== "sldId" || !opens) continue;
    const part = paths.get(attribute(tag, "r:id") ?? "") ?? "";
    const notes = [...targets(archive, part).values()].find((t) => t.includes("notesSlides/"));
    slides.push({
      ...read(source, part),
      notes: notes ? read(source, notes, "body").items : [],
    });
  }
  return slides.length ? documentOf(slideSections(slides)) : undefined;
}
