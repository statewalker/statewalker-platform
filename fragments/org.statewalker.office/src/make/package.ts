// A new Office file: its parts, what each is, and what each points to.

import { strToU8, type Zippable, zipSync } from "fflate";
import { escaped } from "../word/tree.js";

export const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
export const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const TYPE = "application/vnd.openxmlformats-officedocument";
const PICTURES = { png: "image/png", jpeg: "image/jpeg", gif: "image/gif" } as const;

export class NewFile {
  readonly #parts = new Map<string, Uint8Array>();
  readonly #types: string[] = [];
  readonly #relations = new Map<string, string[]>();

  /** `main`: the part a reader begins with. */
  constructor(main: string) {
    this.relate("", "officeDocument", main);
  }

  /** Adds a part of a type ("spreadsheetml.worksheet"). */
  add(name: string, type: string, xml: string): void {
    this.#parts.set(name, strToU8(HEAD + xml));
    this.#types.push(`<Override PartName="/${name}" ContentType="${TYPE}.${type}+xml"/>`);
  }

  /** Adds a picture beside the part's folder; answers its part. */
  picture(folder: string, bytes: Uint8Array, kind: keyof typeof PICTURES): string {
    const name = `${folder}/media/image${this.#parts.size + 1}.${kind}`;
    this.#parts.set(name, bytes);
    return name;
  }

  /** `from` points to another part, or to an address outside; answers the pointer's id. */
  relate(from: string, kind: string, to: string, outside = false): string {
    const own = this.#relations.get(from) ?? [];
    this.#relations.set(from, own);
    const id = `rId${own.length + 1}`;
    own.push(
      `<Relationship Id="${id}" Type="${OFFICE}/${kind}" Target="${escaped(outside ? to : `/${to}`)}"${outside ? ' TargetMode="External"' : ""}/>`,
    );
    return id;
  }

  bytes(): Uint8Array {
    const defaults = [
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '<Default Extension="xml" ContentType="application/xml"/>',
      ...Object.entries(PICTURES).map(
        ([kind, type]) => `<Default Extension="${kind}" ContentType="${type}"/>`,
      ),
    ];
    const text = (xml: string): Zippable[string] => [strToU8(HEAD + xml), { level: 6 }];
    const all: Zippable = {
      "[Content_Types].xml": text(
        `<Types xmlns="${PACKAGE}/content-types">${defaults.join("")}${this.#types.join("")}</Types>`,
      ),
    };
    for (const [from, relations] of this.#relations) {
      const at = from.lastIndexOf("/") + 1;
      all[`${from.slice(0, at)}_rels/${from.slice(at)}.rels`] = text(
        `<Relationships xmlns="${PACKAGE}/relationships">${relations.join("")}</Relationships>`,
      );
    }
    for (const [name, bytes] of this.#parts)
      all[name] = [bytes, { level: name.includes("/media/") ? 0 : 6 }];
    return zipSync(all, { mtime: new Date(Date.UTC(1980, 0, 2)) });
  }
}
