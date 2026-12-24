// Office files as documents: the bytes of a Word, Excel, PowerPoint or OpenDocument file to its
// sections. Read on every host, with no DOM, within bounds (fragment.compare's archive.ts and
// ./model.js): a file may be made to harm its reader.

import { openArchive, TooLarge } from "@statewalker/fragment.compare/archive";
import { tagsOf } from "@statewalker/fragment.compare/xml";
import type { ContentDocument } from "@statewalker/system.files/api";
import { Unreadable } from "@statewalker/system.files/content";
import { excel } from "./excel.js";
import { Budget, type Source } from "./model.js";
import { openDocument } from "./opendocument.js";
import { powerpoint } from "./powerpoint.js";
import { word } from "./word.js";

/** The files read. */
export const OFFICE_EXTENSIONS = [
  ...[".docx", ".docm", ".dotx", ".dotm", ".xlsx", ".xlsm", ".xltx", ".xltm"],
  ...[".pptx", ".pptm", ".ppsx", ".potx"],
  ...[".odt", ".ott", ".ods", ".ots", ".odp", ".otp"],
];

/** How a file of the older Office formats begins; one with a password is wrapped in it. */
const COMPOUND = [0xd0, 0xcf, 0x11, 0xe0];

/** The document in `bytes`; throws `Unreadable` when there is none to read. */
export function officeDocument(name: string, bytes: Uint8Array): ContentDocument {
  if (COMPOUND.every((byte, i) => bytes[i] === byte)) throw new Unreadable("protected");
  let document: ContentDocument | undefined;
  try {
    const archive = openArchive(bytes);
    if (archive) {
      const source: Source = { archive, budget: new Budget(), name };
      const has = (part: string) => archive.names.includes(part);
      // an OpenDocument file with a password names its parts, and has them encrypted
      if (has("META-INF/manifest.xml") && encrypted(source)) throw new Unreadable("protected");
      if (has("word/document.xml")) document = word(source);
      else if (has("xl/workbook.xml")) document = excel(source);
      else if (has("ppt/presentation.xml")) document = powerpoint(source);
      else if (has("content.xml")) document = openDocument(source);
    }
  } catch (e) {
    if (e instanceof Unreadable) throw e;
    throw new Unreadable(e instanceof TooLarge ? "too-large" : "damaged");
  }
  if (!document) throw new Unreadable("damaged");
  return document;
}

/** Whether an OpenDocument file's parts are encrypted. */
function encrypted({ archive }: Source): boolean {
  for (const { local } of tagsOf(archive, "META-INF/manifest.xml"))
    if (local === "encryption-data") return true;
  return false;
}
