// What a piece of a Word document holds besides its words, that would go with it when it is taken
// out: told in words, so that nothing goes unseen. What only marks a place (the ends of a bookmark
// or a comment begun elsewhere, a section's end) is kept instead.

import { isPageBreak } from "./text.js";
import { attr, type El, kid, source, within } from "./tree.js";

const KINDS: Record<string, string> = {
  "w:commentReference": "comment",
  "w:footnoteReference": "footnote",
  "w:endnoteReference": "endnote",
  "w:fldSimple": "field",
  "w:ins": "tracked change",
  "w:del": "tracked change",
  "w:moveFrom": "tracked change",
  "w:moveTo": "tracked change",
  "w:sdt": "content control",
  "w:sym": "symbol",
  "w:ruby": "reading aid",
  "w:object": "embedded object",
  "w:pict": "drawn shape",
  "w:drawing": "drawn shape",
  "mc:AlternateContent": "drawn shape",
  "m:oMath": "formula",
  "w:altChunk": "part of another file",
  "w:subDoc": "part of another file",
};
/** Counted whole: what is in one goes with it. */
const WHOLE = /^(w:(object|pict|drawing|ruby)|mc:AlternateContent|m:oMath)$/;
/** Bookmarks Word makes for itself. */
const OWN = /^_(GoBack|Toc|Hlk)/;

function kindOf(xml: string, el: El): string | undefined {
  // a mark in the properties (an inserted row, a paragraph's end) is formatting, not content
  if (/^w:(ins|del)$/.test(el.name) && /Pr$/.test(el.parent?.name ?? "")) return undefined;
  if (el.name === "w:drawing" && xml.slice(el.inner, el.close).includes("<pic:pic"))
    return "picture";
  if (el.name === "w:br") return isPageBreak(xml, el) ? "page break" : undefined;
  if (el.name === "w:fldChar")
    return attr(xml, el, "w:fldCharType") === "begin" ? "field" : undefined;
  if (el.name === "w:bookmarkStart")
    return OWN.test(attr(xml, el, "w:name") ?? "") ? undefined : "bookmark";
  return KINDS[el.name];
}

/** What `els` hold: "2 pictures, 1 comment"; empty for nothing but words. */
export function heldBy(xml: string, els: readonly El[]): string {
  const count = new Map<string, number>();
  const look = (el: El) => {
    const kind = kindOf(xml, el);
    if (kind) count.set(kind, (count.get(kind) ?? 0) + 1);
    if (!WHOLE.test(el.name)) for (const k of el.kids) look(k);
  };
  els.forEach(look);
  return [...count].map(([kind, n]) => `${n} ${n > 1 ? many(kind) : kind}`).join(", ");
}
const many = (kind: string) =>
  kind.startsWith("part ") ? kind.replace("part", "parts") : `${kind}s`;

/** Whether a field begins in `el` and ends outside of it, or the other way round. */
export function cutsField(xml: string, el: El): boolean {
  let open = 0;
  for (const e of within(el)) {
    if (e.name !== "w:fldChar") continue;
    const type = attr(xml, e, "w:fldCharType");
    if (type === "begin") open++;
    else if (type === "end" && --open < 0) return true;
  }
  return open !== 0;
}

const RANGE = /^w:(bookmark|commentRange|permission|perm|moveFromRange|moveToRange)(Start|End)$/;

/** The marks in `el` whose other end is outside of it, as they are written. */
export function openMarks(xml: string, el: El): string {
  const ends = new Map<string, El>();
  for (const e of within(el)) {
    const [, kind, end] = RANGE.exec(e.name) ?? [];
    if (!kind) continue;
    const key = `${kind} ${attr(xml, e, "w:id")}`;
    if (end === "End" && ends.has(key)) ends.delete(key);
    else ends.set(key, e);
  }
  return [...ends.values()].map((e) => source(xml, e)).join("");
}

/** A section's properties that its last paragraph holds. */
export const sectionIn = (paragraph: El) => kid(kid(paragraph, "w:pPr"), "w:sectPr");
