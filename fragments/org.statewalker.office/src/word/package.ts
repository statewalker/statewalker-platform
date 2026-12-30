// A Word file being changed: its parts, those that are written anew, and what else a change may
// need beside the text (a style, a list, a picture, a link), each added at the end of its part.

import { type Archive, openArchive } from "@statewalker/fragment.compare/archive";
import { attribute, tagsOf } from "@statewalker/fragment.compare/xml";
import { Unreadable } from "@statewalker/system.files/content";
import { strFromU8, strToU8, type Zippable, zipSync } from "fflate";
import { BODY } from "../content/word.js";
import { escaped } from "./tree.js";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const MAIN = "application/vnd.openxmlformats-officedocument.wordprocessingml";
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const RELS = "word/_rels/document.xml.rels";
const TYPES = "[Content_Types].xml";

/** How long one file may take to read and change (ms), and how much is read of it. */
const LIMITS = { size: 256 * 1024 * 1024, parts: 10_000, time: 10_000, part: 48 * 1024 * 1024 };

/** The parts that a change may add to a file that has none of them. */
const EMPTY = {
  "word/styles.xml": {
    type: `${MAIN}.styles+xml`,
    relation: "styles",
    xml: `${HEAD}<w:styles xmlns:w="${W}"></w:styles>`,
  },
  "word/numbering.xml": {
    type: `${MAIN}.numbering+xml`,
    relation: "numbering",
    xml: `${HEAD}<w:numbering xmlns:w="${W}"></w:numbering>`,
  },
} as const;

/** Pictures Word shows, by how their bytes begin. */
export const PICTURES = { png: "image/png", jpeg: "image/jpeg", gif: "image/gif" } as const;

export class WordFile {
  readonly #archive: Archive;
  readonly #made = new Map<string, Uint8Array | string>();

  constructor(archive: Archive) {
    this.#archive = archive;
  }

  static open(bytes: Uint8Array): WordFile {
    const archive = openArchive(bytes, LIMITS);
    if (!archive?.names.includes(BODY)) throw new Unreadable("damaged");
    return new WordFile(archive);
  }

  /** A document with nothing in it, on A4 paper. */
  static empty(): WordFile {
    const parts: Record<string, string> = {
      [TYPES]: `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/${BODY}" ContentType="${MAIN}.document.main+xml"/></Types>`,
      "_rels/.rels": `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="${BODY}"/></Relationships>`,
      [BODY]: `${HEAD}<w:document xmlns:w="${W}" xmlns:r="${OFFICE}"><w:body><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    };
    const file = new WordFile({ names: [], listed: [], read: () => undefined, tick() {} });
    for (const [name, xml] of Object.entries(parts)) file.write(name, xml);
    file.append(
      "word/styles.xml",
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>',
    );
    return file;
  }

  /** The file for the readers of its content: its parts as they are now. */
  get archive(): Archive {
    const { listed, tick } = this.#archive;
    return {
      names: [...new Set([...this.#archive.names, ...this.#made.keys()])].sort(),
      listed,
      tick,
      read: (name) => {
        const made = this.#made.get(name);
        return typeof made === "string" ? strToU8(made) : (made ?? this.#archive.read(name));
      },
    };
  }

  has(name: string): boolean {
    return this.#made.has(name) || this.#archive.names.includes(name);
  }

  tick = () => this.#archive.tick();

  /** A part's text; empty when there is none. */
  text(name: string): string {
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
    this.#made.set(name, content);
  }

  /** Puts `xml` last in the root element of a part, or first before what `before` finds. */
  append(name: string, xml: string, before?: RegExp): void {
    let text = this.text(name);
    const empty = EMPTY[name as keyof typeof EMPTY];
    if (!text && empty) {
      text = empty.xml;
      this.append(TYPES, `<Override PartName="/${name}" ContentType="${empty.type}"/>`);
      this.relate(empty.relation, name.slice("word/".length));
    }
    if (!text && name === RELS)
      text = `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"></Relationships>`;
    // a root with nothing in it
    text = text.replace(/<([\w:]+)([^<>]*)\/>\s*$/, "<$1$2></$1>");
    const found = before ? text.search(before) : -1;
    const at = found < 0 ? text.lastIndexOf("</") : found;
    if (at < 0) throw new Unreadable("damaged");
    this.write(name, text.slice(0, at) + xml + text.slice(at));
  }

  /** A relationship of the document's text: its id. */
  relate(type: string, target: string, external = false): string {
    const text = this.text(RELS);
    let n = 1;
    while (text.includes(`"rId${n}"`)) n++;
    this.append(
      RELS,
      `<Relationship Id="rId${n}" Type="${OFFICE}/${type}" Target="${escaped(target)}"${external ? ' TargetMode="External"' : ""}/>`,
    );
    return `rId${n}`;
  }

  /** Keeps a picture in the file: the id of its relationship. */
  picture(bytes: Uint8Array, kind: keyof typeof PICTURES): string {
    let n = 1;
    while (this.has(`word/media/image${n}.${kind}`)) n++;
    this.write(`word/media/image${n}.${kind}`, bytes);
    if (!new RegExp(`Extension="${kind}"`, "i").test(this.text(TYPES)))
      // the defaults come before the overrides
      this.append(
        TYPES,
        `<Default Extension="${kind}" ContentType="${PICTURES[kind]}"/>`,
        /<Override\b/,
      );
    return this.relate("image", `media/image${n}.${kind}`);
  }

  /** The file's bytes: the parts not written anew are those it had. */
  bytes(): Uint8Array {
    const parts: Zippable = Object.create(null);
    const had = this.#archive.listed.filter((name) => !name.endsWith("/"));
    for (const name of new Set([...had, ...this.#made.keys()])) {
      const made = this.#made.get(name);
      const bytes = typeof made === "string" ? strToU8(made) : (made ?? this.#archive.read(name));
      if (bytes) parts[name] = [bytes, { level: /\.(png|jpe?g|gif|zip)$/i.test(name) ? 0 : 6 }];
    }
    return zipSync(parts, { mtime: new Date(Date.UTC(1980, 0, 2)) });
  }
}

/** The styles of a file: found by the names Word gives them, or added. */
export class Styles {
  readonly #file: WordFile;
  readonly #ids = new Map<string, string>();
  /** The style of a paragraph that names none. */
  #normal = "";

  constructor(file: WordFile) {
    this.#file = file;
    let id: string | undefined;
    let type = "";
    for (const { name, tag, closes } of tagsOf(file.archive, "word/styles.xml")) {
      if (name === "w:style") {
        id = closes ? undefined : attribute(tag, "w:styleId");
        type = attribute(tag, "w:type") ?? type;
        if (id && type === "paragraph" && /^(1|true|on)$/.test(attribute(tag, "w:default") ?? ""))
          this.#normal = id;
      } else if (id && name === "w:name")
        this.#ids.set(`${type} ${attribute(tag, "w:val")?.toLowerCase()}`, id);
    }
  }

  /** The id of the paragraph style Word knows by `name`, when the file has it. */
  known(name: string): string | undefined {
    return this.#ids.get(`paragraph ${name.toLowerCase()}`);
  }

  /** The id of a style Word knows by `name`; made as `STYLES` says when the file has none. */
  id(name: keyof typeof STYLES): string {
    const { type, xml } = STYLES[name];
    const key = `${type} ${name.toLowerCase()}`;
    const known = this.#ids.get(key);
    if (known) return known;
    let id = name.replace(/(^| )(\w)/g, (_, _space, letter) => letter.toUpperCase());
    while ([...this.#ids.values()].includes(id)) id += "1";
    const based =
      type === "paragraph" && this.#normal
        ? `<w:basedOn w:val="${escaped(this.#normal)}"/><w:next w:val="${escaped(this.#normal)}"/>`
        : "";
    this.#file.append(
      "word/styles.xml",
      `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${name}"/>${based}${xml}</w:style>`,
    );
    this.#ids.set(key, id);
    return id;
  }
}

const heading = (n: number, size: number) => ({
  type: "paragraph",
  xml: `<w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${n === 1 ? 360 : 240}" w:after="${n < 3 ? 120 : 80}"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr>`,
});
const line = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`;
const STYLES = {
  "heading 1": heading(1, 32),
  "heading 2": heading(2, 28),
  "heading 3": heading(3, 24),
  "heading 4": heading(4, 22),
  "heading 5": heading(5, 22),
  "heading 6": heading(6, 22),
  "List Paragraph": {
    type: "paragraph",
    xml: '<w:qFormat/><w:pPr><w:ind w:left="720"/><w:contextualSpacing/></w:pPr>',
  },
  Quote: {
    type: "paragraph",
    xml: '<w:qFormat/><w:pPr><w:ind w:left="567" w:right="567"/></w:pPr><w:rPr><w:i/><w:iCs/></w:rPr>',
  },
  "HTML Preformatted": {
    type: "paragraph",
    xml: '<w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>',
  },
  Hyperlink: {
    type: "character",
    xml: '<w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr>',
  },
  "Table Grid": {
    type: "table",
    xml: `<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(line).join("")}</w:tblBorders><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr>`,
  },
};

/** The lists of a file, those a change adds. */
export class Lists {
  readonly #file: WordFile;
  readonly #abstracts = new Map<string, number>();
  constructor(file: WordFile) {
    this.#file = file;
  }

  /** A new list, `ordered` telling which of its levels are numbered: its number. Its level `from`
   * begins with `start`. */
  add(ordered: readonly boolean[], start = 1, from = 0): number {
    const text = this.#file.text("word/numbering.xml");
    const next = (pattern: RegExp) =>
      Math.max(0, ...[...text.matchAll(pattern)].map(([, n]) => Number(n))) + 1;
    const key = ordered.join();
    let abstract = this.#abstracts.get(key);
    if (abstract === undefined) {
      abstract = next(/<w:abstractNum\s[^<>]*w:abstractNumId="(\d+)"/g);
      this.#abstracts.set(key, abstract);
      const formats = ["decimal", "lowerLetter", "lowerRoman"];
      const bullets = ["•", "–", "▪"];
      const levels = Array.from({ length: 9 }, (_, i) => {
        // a level the text does not use is as the one above it
        const numbers = ordered[i] ?? ordered.at(-1);
        return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${numbers ? formats[i % 3] : "bullet"}"/><w:lvlText w:val="${numbers ? `%${i + 1}.` : bullets[i % 3]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
      });
      this.#file.append(
        "word/numbering.xml",
        `<w:abstractNum w:abstractNumId="${abstract}"><w:multiLevelType w:val="hybridMultilevel"/>${levels.join("")}</w:abstractNum>`,
        /<w:(num|numIdMacAtCleanup)[\s>]/,
      );
    }
    const num = next(/<w:num\s[^<>]*w:numId="(\d+)"/g);
    this.#file.append(
      "word/numbering.xml",
      `<w:num w:numId="${num}"><w:abstractNumId w:val="${abstract}"/><w:lvlOverride w:ilvl="${from}"><w:startOverride w:val="${start}"/></w:lvlOverride></w:num>`,
      /<w:numIdMacAtCleanup[\s>]/,
    );
    return num;
  }
}
