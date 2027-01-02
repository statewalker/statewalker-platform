// Word and PowerPoint files taken apart: each paragraph is a piece, wherever it stands (a table, a
// header, a note, a text box). What is no words is a mark: a picture, a note's number, a field, and
// each stretch that looks otherwise than most of its paragraph. Only the runs of a translated paragraph
// are written anew; all else in the file keeps its bytes.

import { attribute, decode } from "@statewalker/fragment.compare/xml";
import {
  archiveOf,
  attr,
  type El,
  escaped,
  kid,
  OfficeFile,
  type Splice,
  source,
  spliced,
  treeOf,
} from "@statewalker/fragment.office/package";
import { hasWords, Marked, type Piece, partsOf, type Taken } from "./marks.js";
import { around, inOneLine } from "./spaces.js";

/** How a kind of document writes its text. */
interface Kind {
  main: string;
  /** The parts that have text people read, in their order. */
  parts: RegExp;
  paragraph: string;
  run: string;
  look: string;
  words: string;
}
const WORD: Kind = {
  main: "word/document.xml",
  parts:
    /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes|charts\/chart\d+|diagrams\/(?:data|drawing)\d+)\.xml$/,
  paragraph: "w:p",
  run: "w:r",
  look: "w:rPr",
  words: "w:t",
};
const DRAWN: Kind = {
  main: "ppt/presentation.xml",
  parts:
    /^ppt\/(?:slides\/slide\d+|notesSlides\/notesSlide\d+|charts\/chart\d+|diagrams\/(?:data|drawing)\d+)\.xml$/,
  paragraph: "a:p",
  run: "a:r",
  look: "a:rPr",
  words: "a:t",
};

/** Says nothing of the text: what the speller found, where a page ended when it was last shown. */
const ASIDE = /^(?:w:proofErr|w:softHyphen|w:lastRenderedPageBreak|w:annotationRef)$/;
/** Holds words as a paragraph does. */
const HOLDS =
  /^(?:w:hyperlink|w:ins|w:moveTo|w:smartTag|w:customXml|w:sdt|w:fldSimple|w:dir|w:bdo)$/;
/** A field whose result a person types: Word does not work it out again. */
const TYPED = /^\s*(?:HYPERLINK|FORMTEXT)\b/i;
/** Comes last in a paragraph. */
const LAST = /^a:endParaRPr$/;
const HEADING = /^(?:heading|title|titre|titolo|t[ií]tulo|[üu]?berschrift|rubrik|kop)/i;
/** PowerPoint keeps a link in the look of its words. */
const LINK = /<a:hlink/;
const DEEP = 20;
/** A paragraph with more marks is no text that a model can keep in order: it stays as it is. */
const MARKS = 500;

/** A stretch of a paragraph. */
type Atom =
  | { text: string; look: string; from: Stay[] }
  | { stays: Stay[]; field?: "begin" | "separate" | "end"; code?: string }
  | { open: () => string; close: () => string; inner: Atom[]; from: Stay[] };
/** An element that stays as it is; `look`, of the run that it is in, when it is in one. */
interface Stay {
  el: El;
  look?: string;
}
const staysOf = (atoms: readonly Atom[]) => atoms.flatMap((a) => ("stays" in a ? a.stays : a.from));

interface Paragraph {
  part: string;
  el: El;
  /** The paragraphs inside of it: of a text box that is anchored in it. */
  inner: Paragraph[];
  piece?: number;
  render?: (text: string) => string;
}

const looked = (xml: string, look: El | undefined) =>
  look
    ? source(xml, look)
        .replace(/<w:(?:lang|noProof)\b[^<>]*\/>/g, "")
        .replace(
          /^(<a:rPr\b[^<>]*?)(\/?>)/,
          (_, tag: string, end: string) =>
            tag.replace(/\s(?:lang|altLang|dirty|err|smtClean)="[^"]*"/g, "") + end,
        )
        .replace(/^<w:rPr>\s*<\/w:rPr>$|^<w:rPr\/>$|^<a:rPr\/>$|^<a:rPr>\s*<\/a:rPr>$/, "")
    : "";

export function officePieces(
  name: string,
  bytes: Uint8Array,
  /** The language it is translated into: what the speller reads it as. */
  to = "",
): Taken {
  const kind = /\.pptx$/i.test(name) ? DRAWN : WORD;
  const file = new OfficeFile(archiveOf(bytes, kind.main), kind.main);
  const pieces: Piece[] = [];
  const parts: { name: string; xml: string; all: Paragraph[] }[] = [];
  let texts: readonly (string | undefined)[] = [];
  let tracked = false;

  const number = (part: string) => Number(/\d+/.exec(part.slice(part.lastIndexOf("/")))?.[0] ?? 0);
  const names = file.archive.names
    .filter((part) => kind.parts.test(part))
    .sort(
      (a, b) =>
        Number(b === kind.main) - Number(a === kind.main) ||
        number(a) - number(b) ||
        Number(/\/notes/.test(a)) - Number(/\/notes/.test(b)),
    );
  for (const part of names) {
    const xml = file.text(part);
    const drawn = kind === DRAWN || /\/(?:charts|diagrams)\//.test(part);
    const all: Paragraph[] = [];
    let under = "";
    const walk = (el: El, holder: Paragraph[]) => {
      for (const k of el.kids) {
        // paragraphs that are filled in from elsewhere, or not to be changed
        if (locked(xml, k)) continue;
        let into = holder;
        if (k.name === (drawn ? "a:p" : "w:p")) {
          const paragraph: Paragraph = { part, el: k, inner: [] };
          holder.push(paragraph);
          // those inside first: what stays of this one holds them
          into = paragraph.inner;
          walk(k, into);
          const title = take(xml, paragraph, drawn ? DRAWN : WORD, under);
          if (title) under = title;
        } else walk(k, into);
      }
    };
    walk(treeOf(xml, file.tick), all);
    parts.push({ name: part, xml, all });
  }

  /** The source from `from` to `to`, with the paragraphs in it as they are now. */
  function copy(xml: string, from: number, to: number, inside: readonly Paragraph[]): string {
    const splices: Splice[] = [];
    // they are in the order of the file, and a paragraph can have thousands
    let low = 0;
    for (let high = inside.length; low < high; ) {
      const middle = (low + high) >> 1;
      if ((inside[middle] as Paragraph).el.at < from) low = middle + 1;
      else high = middle;
    }
    for (; low < inside.length; low++) {
      const { el, render, piece, inner } = inside[low] as Paragraph;
      if (el.end > to) break;
      const text = piece === undefined ? undefined : texts[piece];
      const made = text === undefined || !render ? copy(xml, el.at, el.end, inner) : render(text);
      splices.push({ from: el.at - from, to: el.end - from, text: made });
    }
    return splices.length ? spliced(xml.slice(from, to), splices) : xml.slice(from, to);
  }

  /** Makes a piece of a paragraph that has words; answers its words when it is a heading. */
  function take(xml: string, paragraph: Paragraph, its: Kind, under: string): string | undefined {
    const { el: p } = paragraph;
    const properties = p.kids.find((k) => k.name === (its === WORD ? "w:pPr" : "a:pPr"));
    const last = p.kids.find((k) => LAST.test(k.name));
    const kept = (el: El) => copy(xml, el.at, el.end, paragraph.inner);

    /** A stretch of a field or of a picture, as the source has it, each in a run of its own. */
    const staying = (stays: readonly Stay[]) =>
      stays
        .map(({ el, look }) =>
          look === undefined ? kept(el) : `<${its.run}>${look}${kept(el)}</${its.run}>`,
        )
        .join("");

    function atomsOf(el: El, depth: number): Atom[] {
      const atoms: Atom[] = [];
      for (const k of el.kids) {
        if (k === properties || k === last || ASIDE.test(k.name) || /Pr$/.test(k.name)) continue;
        if (k.name === its.run) {
          const own = kid(k, its.look);
          const look = looked(xml, own);
          const run = own ? source(xml, own) : "";
          for (const t of k.kids) {
            if (t === own || ASIDE.test(t.name)) continue;
            if (t.name === its.words) {
              const text = decode(xml.slice(t.inner, t.close));
              if (text) atoms.push({ text, look, from: [{ el: t, look: run }] });
            } else if (t.name === "w:noBreakHyphen")
              atoms.push({ text: "\u2011", look, from: [{ el: t, look: run }] });
            else {
              const type = t.name === "w:fldChar" ? attr(xml, t, "w:fldCharType") : undefined;
              const code = t.name === "w:instrText" ? decode(xml.slice(t.inner, t.close)) : "";
              atoms.push({
                stays: [{ el: t, look: run }],
                ...(type ? { field: type as "begin" } : {}),
                ...(code ? { code } : {}),
              });
            }
          }
          continue;
        }
        if (k.name === "w:del" || k.name === "w:moveFrom") tracked = true;
        if (HOLDS.test(k.name) && depth < DEEP && !locked(xml, k)) {
          const content = k.name === "w:sdt" ? kid(k, "w:sdtContent") : k;
          // what it says of itself stands before its words, and stays
          const own = k.kids.find((its) => /^w:(?:smartTag|customXml)Pr$/.test(its.name));
          const begin = own ? own.end : content?.inner;
          if (content && begin !== undefined && content.close > begin) {
            const inner = atomsOf(content, depth + 1);
            if (hasText(inner)) {
              atoms.push({
                open: () => copy(xml, k.at, begin, paragraph.inner),
                close: () => copy(xml, content.close, k.end, paragraph.inner),
                inner,
                from: [{ el: k }],
              });
              continue;
            }
          }
        }
        atoms.push({ stays: [{ el: k }] });
      }
      return fields(atoms, staying);
    }

    const atoms = atomsOf(p, 0);
    if (!hasText(atoms)) return undefined;
    // what stands before the first words and after the last needs no mark
    const first = atoms.findIndex((a) => !("stays" in a));
    const end = atoms.findLastIndex((a) => !("stays" in a)) + 1;
    const stay = (some: Atom[]) => staying(staysOf(some));

    const marked = new Marked();
    /** What each mark writes, beside the numbers of `marked`. */
    const marks: (
      | { alone: () => string }
      | { look: string; open?: () => string; close?: () => string }
    )[] = [];
    const say = (some: Atom[]): string => {
      const base = mostly(some);
      for (let i = 0; i < some.length; i++) {
        const atom = some[i] as Atom;
        if ("stays" in atom) {
          const stays = [...atom.stays];
          for (let next = some[i + 1]; next && "stays" in next; next = some[i + 1]) {
            stays.push(...next.stays);
            i++;
          }
          marks.push({ alone: () => staying(stays) });
          marked.alone(stays.map(({ el }) => bare(source(xml, el))).join(""));
        } else if ("inner" in atom) {
          const mark: (typeof marks)[number] = { look: "", open: atom.open, close: atom.close };
          marks.push(mark);
          marked.pair({ open: bare(atom.open()), close: "" }, () => {
            mark.look = say(atom.inner);
          });
        } else {
          let { text } = atom;
          const { look } = atom;
          for (let next = some[i + 1]; next && "text" in next; next = some[i + 1]) {
            if (next.look !== look && next.text.trim()) break;
            text += next.text;
            i++;
          }
          if (look === base || !text.trim()) marked.say(text);
          else {
            // spaces at its ends are no part of the mark
            const { before, after } = around(text);
            const words = text.trim();
            if (before) marked.say(before);
            marks.push({ look });
            marked.pair({ open: look, close: "", soft: !LINK.test(look) }, () => marked.say(words));
            if (after) marked.say(after);
          }
        }
      }
      return base;
    };
    const base = say(atoms.slice(first, end));
    const { piece } = marked;
    if (!hasWords(piece.text) || marks.length > MARKS) return undefined;
    const { before, after } = around(piece.text);
    const text = piece.text.trim();
    const title = titled(xml, p, its);
    paragraph.piece = pieces.push({ ...piece, text, ...(under && !title ? { under } : {}) }) - 1;

    paragraph.render = (translation) => {
      const looks = [base];
      let made = "";
      for (const part of partsOf(before + translation.trim() + after)) {
        if (typeof part === "string") {
          const words = escaped(inOneLine(part));
          const space = its === WORD ? ' xml:space="preserve"' : "";
          const look = looks.at(-1) ?? "";
          made += `<${its.run}>${inLanguage(look)}<${its.words}${space}>${words}</${its.words}></${its.run}>`;
          continue;
        }
        const [n] = Object.values(part);
        const mark = marks[(n as number) - 1];
        if (!mark) continue;
        if ("alone" in mark) made += mark.alone();
        else if ("open" in part) {
          made += mark.open?.() ?? "";
          looks.push(mark.look);
        } else {
          made += mark.close?.() ?? "";
          looks.pop();
        }
      }
      return [
        xml.slice(p.at, p.inner),
        properties ? source(xml, properties) : "",
        stay(atoms.slice(0, first)),
        made,
        stay(atoms.slice(end)),
        last ? source(xml, last) : "",
        xml.slice(p.close, p.end),
      ].join("");
    };
    return title ? text.replace(/<[^<>]*>/g, "").slice(0, 200) : undefined;
  }

  const language = localeOf(to);
  /** PowerPoint keeps the language with each run; Word in its styles. */
  const inLanguage = (look: string) => {
    if (!language || kind === WORD) return look;
    return look
      ? look.replace(/^<a:rPr\b/, `$& lang="${language}"`)
      : `<a:rPr lang="${language}"/>`;
  };

  const put = (its: readonly (string | undefined)[]) => {
    texts = its;
    for (const { name, xml, all } of parts) {
      const made = copy(xml, 0, xml.length, all);
      if (made !== xml) file.write(name, made);
    }
    const styles = kind === WORD && language ? file.text("word/styles.xml") : "";
    const spelled = styles.replace(
      /(<w:lang\b[^<>]*\bw:val=")[^"]*"/g,
      (_, tag: string) => `${tag}${language}"`,
    );
    if (spelled !== styles) file.write("word/styles.xml", spelled);
  };
  return {
    pieces,
    signed: file.signed,
    tracked,
    write(its) {
      put(its);
      return file.bytes();
    },
    steady(its) {
      put(its);
      const { archive } = file;
      return archive.names
        .filter((part) => !part.startsWith("docProps/"))
        .map((part) => {
          const text = new TextDecoder("latin1").decode(archive.read(part));
          return `${part}\n${/\.(?:xml|rels)$/.test(part) ? plainly(text) : text}`;
        })
        .join("\n");
    },
  };
}

/** XML as one of its ways to be written: the editors here write the same elements with other quotes,
 * spaces and empty tags than Word. */
const plainly = (xml: string) =>
  xml
    .replace(/^(?:\u00ef\u00bb\u00bf)?\s*<\?xml[^<>]*\?>\s*/, "")
    .replace(/<[^<>]*>/g, (tag) =>
      tag
        .replace(/\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_, one?: string, two?: string) => {
          return `="${(one ?? two ?? "").replaceAll('"', "&quot;").replaceAll("&apos;", "'")}"`;
        })
        .replace(/\s+(\/?>)$/, "$1"),
    )
    .replace(/<([^\s<>/]+)([^<>]*)><\/\1>/g, "<$1$2/>");

/** `de` as Office writes it: `de-DE`. */
function localeOf(to: string): string {
  try {
    const { language, region } = new Intl.Locale(to).maximize();
    return region ? `${language}-${region}` : language;
  } catch {
    return "";
  }
}

/** An element without the words in it, and without what Word says of who wrote it. */
const bare = (xml: string) =>
  xml
    .replace(/<w:txbxContent>[\s\S]*?<\/w:txbxContent>/g, "")
    .replace(/>[^<]+</g, "><")
    .replace(/\s(?:w:rsid\w*|w14:\w+|lang|dirty|err)="[^"]*"/g, "");

const hasText = (atoms: readonly Atom[]): boolean =>
  atoms.some((a) => ("text" in a ? /\S/.test(a.text) : "inner" in a && hasText(a.inner)));

/** The look that most letters have; of words beside a link, never the link's. */
function mostly(atoms: readonly Atom[]): string {
  const letters = new Map<string, number>();
  for (const a of atoms)
    if ("text" in a) letters.set(a.look, (letters.get(a.look) ?? 0) + a.text.trim().length);
  const words = [...letters].filter(([look, count]) => count && !LINK.test(look));
  return (words.length ? words : [...letters]).reduce(
    (most, its) => (its[1] > most[1] ? its : most),
    ["", 0] as const,
  )[0];
}

/** Filled in from elsewhere, or not to be changed. */
function locked(xml: string, el: El): boolean {
  if (el.name === "w:fldSimple") return !TYPED.test(attr(xml, el, "w:instr") ?? "");
  if (el.name !== "w:sdt") return false;
  const properties = kid(el, "w:sdtPr");
  return !!properties?.kids.some(
    (k) =>
      /:dataBinding$/.test(k.name) ||
      (k.name === "w:lock" && /ontentLocked$/.test(attr(xml, k, "w:val") ?? "")),
  );
}

/** Each field that begins and ends here as one: a typed one holds its words, another stays. */
function fields(atoms: Atom[], staying: (stays: readonly Stay[]) => string): Atom[] {
  const made: Atom[] = [];
  const open: { at: number; code: string; words?: number }[] = [];
  for (const atom of atoms) {
    const now = open.at(-1);
    if (!("stays" in atom)) {
      made.push(atom);
      continue;
    }
    if (now && now.words === undefined) now.code += atom.code ?? "";
    if (atom.field === "begin" && open.length > DEEP) return atoms;
    if (atom.field === "begin") open.push({ at: made.length, code: "" });
    made.push(atom);
    if (atom.field === "separate" && now) now.words = made.length;
    if (atom.field !== "end" || !now) continue;
    open.pop();
    const all = made.splice(now.at);
    const inner = now.words === undefined ? [] : all.slice(now.words - now.at, -1);
    made.push(
      TYPED.test(now.code) && hasText(inner)
        ? {
            open: () => staying(staysOf(all.slice(0, (now.words as number) - now.at))),
            close: () => staying(staysOf(all.slice(-1))),
            inner,
            from: staysOf(all),
          }
        : { stays: staysOf(all) },
    );
  }
  return made;
}

/** Whether a paragraph is a heading, or the title of a slide. */
function titled(xml: string, p: El, its: Kind): boolean {
  if (its === WORD) {
    const style = kid(kid(p, "w:pPr"), "w:pStyle");
    return !!style && HEADING.test(attribute(xml.slice(style.at, style.inner), "w:val") ?? "");
  }
  const shape = p.parent?.parent;
  const holder = kid(kid(kid(shape, "p:nvSpPr"), "p:nvPr"), "p:ph");
  return !!holder && /^(?:title|ctrTitle)$/.test(attr(xml, holder, "type") ?? "");
}
