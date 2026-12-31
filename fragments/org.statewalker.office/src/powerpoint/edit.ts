// The words of a presentation's slides and notes replaced as an agent asks. Only the letters that
// differ are written, each where the one it replaces was, so they keep their look; pictures,
// charts and the place of everything stay.

import { attribute, decode, tagsOf, targets } from "@statewalker/fragment.compare/xml";
import type { ChangedPlace, DocumentEdit, EditedDocument } from "@statewalker/system.files/api";
import { NotEdited, Unreadable } from "@statewalker/system.files/content";
import { Budget } from "../content/model.js";
import { powerpoint } from "../content/powerpoint.js";
import { archiveOf, OfficeFile } from "../parts.js";
import { SIGNS, waysToAsk } from "../word/edit.js";
import { differences, placeIn, places as placesOf } from "../word/text.js";
import {
  above,
  attr,
  type El,
  escaped,
  kid,
  type Splice,
  source,
  spliced,
  treeOf,
  within,
} from "../word/tree.js";

const BOOK = "ppt/presentation.xml";
/** Placeholders the reader leaves out: a slide's number, its date, its footer. */
const ASIDE = /^(sldNum|dt|ftr|hdr|sldImg)$/;

interface Piece {
  el: El;
  text: string;
  start: number;
  /** A line end, or what PowerPoint works out. */
  fixed: boolean;
}
interface Paragraph {
  el: El;
  text: string;
  pieces: Piece[];
  /** In a shape that keeps a second copy of its text. */
  twice: boolean;
}

/** The paragraphs of a slide, or of its notes, that the reader gives. */
function paragraphsOf(xml: string, root: El, notes: boolean): Paragraph[] {
  const found: Paragraph[] = [];
  for (const el of within(root, (e) => e.name === "mc:Fallback")) {
    if (el.name !== "a:p") continue;
    const outside = [...above(el)];
    const shape = outside.find((e) => e.name === "p:sp");
    const holder = kid(kid(kid(shape, "p:nvSpPr"), "p:nvPr"), "p:ph");
    const kind = holder ? (attr(xml, holder, "type") ?? "body") : "";
    if (ASIDE.test(kind) || (notes && kind !== "body")) continue;
    const pieces: Piece[] = [];
    let text = "";
    for (const run of el.kids) {
      const t = kid(run, "a:t");
      const own = run.name === "a:br" ? "\n" : t ? decode(xml.slice(t.inner, t.close)) : "";
      if (!own) continue;
      pieces.push({ el: t ?? run, text: own, start: text.length, fixed: run.name !== "a:r" });
      text += own;
    }
    const copied = outside.some(
      (e) => e.name === "mc:AlternateContent" && e.kids.some((k) => k.name === "mc:Fallback"),
    );
    if (text) found.push({ el, text, pieces, twice: copied });
  }
  return found;
}

/** The splices that make a paragraph say `changes`, each a piece of its text. */
function rewrite(
  xml: string,
  { pieces }: Paragraph,
  changes: readonly Splice[],
  edit: number,
): Splice[] {
  const inside = ({ el, start }: Piece, at: number) =>
    el.inner + placeIn(xml.slice(el.inner, el.close), at - start);
  const words = (piece: Piece, text: string) => {
    const [first = "", ...more] = text.split("\n").map(escaped);
    if (!more.length) return first;
    // a line end stands between two runs of the same look
    const run = piece.el.parent as El;
    const look = kid(run, "a:rPr");
    const between = look
      ? `<a:br>${source(xml, look)}</a:br><a:r>${source(xml, look)}<a:t>`
      : "<a:br/><a:r><a:t>";
    return [first, ...more].join(`</a:t></a:r>${between}`);
  };
  const refuse = (fixed: boolean) => {
    if (!fixed) return;
    const what = "a line end or a field (a date, a number); name the words before and after it";
    throw new NotEdited("cannot-change", { edit, what });
  };
  return changes.flatMap(({ from, to, text }) => {
    const gone = pieces.filter((p) => p.start < to && p.start + p.text.length > from);
    if (gone.length) {
      refuse(gone.some((p) => p.fixed));
      return gone.map((piece, i) => ({
        from: inside(piece, Math.max(from, piece.start)),
        to: inside(piece, Math.min(to, piece.start + piece.text.length)),
        text: i ? "" : words(piece, text),
      }));
    }
    // put between two letters: it goes on as the one before it, where that can be changed
    const before = pieces.find((p) => p.start < from && p.start + p.text.length >= from);
    const after = pieces.find((p) => p.start === from);
    const beside = [before, after].find((p) => p && !p.fixed);
    if (!beside) {
      refuse(true);
      return [];
    }
    const at = inside(beside, from);
    return [{ from: at, to: at, text: words(beside, text) }];
  });
}

export function editPowerPoint(
  name: string,
  bytes: Uint8Array,
  edits: readonly DocumentEdit[],
): EditedDocument {
  const file = new OfficeFile(archiveOf(bytes, BOOK), BOOK);
  if (file.signed) throw new NotEdited("cannot-change", { edit: 1, what: "a signed presentation" });
  const { archive } = file;
  const paths = targets(archive, BOOK);
  const slides: { part: string; notes?: string }[] = [];
  for (const { local, opens, tag } of tagsOf(archive, BOOK)) {
    if (local !== "sldId" || !opens) continue;
    const part = paths.get(attribute(tag, "r:id") ?? "") ?? "";
    const notes = [...targets(archive, part).values()].find((t) => t.includes("notesSlides/"));
    slides.push({ part, ...(notes ? { notes } : {}) });
  }
  // the slides by the keys their reader gives them, which stay through all the changes
  const sections = powerpoint({ archive, budget: new Budget(), name })?.sections;
  if (sections?.length !== slides.length) throw new Unreadable("damaged");
  const places: ChangedPlace[] = [];
  for (const [i, edit] of edits.entries()) {
    const n = i + 1;
    file.tick();
    if (edit.do !== "replace")
      throw new NotEdited("cannot-change", {
        edit: n,
        what: "a presentation, of which only words are replaced (`replace`)",
      });
    const { section, old, all } = edit;
    const at = section === undefined ? -1 : sections.findIndex(({ key }) => key === section);
    if (section !== undefined && at < 0) throw new NotEdited("edit-section", { edit: n, section });
    const parts = slides.flatMap((slide, s) => {
      if (section !== undefined && s !== at) return [];
      const title = sections[s]?.title ?? "";
      const where = `Slide ${s + 1}${title === String(s + 1) ? "" : `: ${title}`}`;
      return [
        { part: slide.part, where, notes: false },
        ...(slide.notes ? [{ part: slide.notes, where: `${where}, notes`, notes: true }] : []),
      ];
    });
    const read = parts.flatMap((p) => {
      const xml = file.text(p.part);
      return xml ? [{ ...p, xml, all: paragraphsOf(xml, treeOf(xml, file.tick), p.notes) }] : [];
    });
    let done = false;
    for (const { old: words, next, look } of waysToAsk(old, edit.new)) {
      const found = read.flatMap((part) =>
        part.all.flatMap((paragraph) => {
          const here = placesOf(look(paragraph.text), words);
          return here.length ? [{ part, paragraph, here }] : [];
        }),
      );
      const count = found.reduce((sum, { here }) => sum + here.length, 0);
      if (!count) continue;
      if (next === undefined) throw new NotEdited("cannot-change", { edit: n, what: SIGNS });
      if (count > 1 && !all) throw new NotEdited("several-there", { edit: n, count });
      if (found.some(({ paragraph }) => paragraph.twice))
        throw new NotEdited("cannot-change", {
          edit: n,
          what: "a drawn shape, which keeps a second copy of its text",
        });
      const splices = new Map<(typeof read)[number], Splice[]>();
      for (const { part, paragraph, here } of found) {
        const changes = here.flatMap((from) =>
          differences(paragraph.text.slice(from, from + words.length), next, look).map((d) => ({
            ...d,
            from: d.from + from,
            to: d.to + from,
          })),
        );
        const mine = splices.get(part) ?? [];
        splices.set(part, [...mine, ...rewrite(part.xml, paragraph, changes, n)]);
        const after = spliced(paragraph.text, changes);
        if (after !== paragraph.text)
          places.push({ edit: n, where: part.where, before: paragraph.text, after });
      }
      for (const [{ part, xml }, all] of splices) file.write(part, spliced(xml, all));
      done = true;
      break;
    }
    if (!done) throw new NotEdited("not-there", { edit: n });
  }
  return { bytes: file.bytes(), places, left: [] };
}
