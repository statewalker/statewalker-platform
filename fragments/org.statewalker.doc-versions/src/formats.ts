// The formats this fragment ships (statewalker/statewalker-root#863): OOXML (.docx, .xlsx, .pptx)
// and ODF (.odt, .ods, .odp), both ZIP archives of XML parts and media, taken apart and put back
// together with fflate (no Node API: it runs on every host). Rebuilt archives are deterministic
// (a fixed time on every entry), so one version always rebuilds to the same bytes; ODF's
// `mimetype` comes first and is stored, as its readers require.
//
// An archive is untrusted: its parts are read within bounds (LIMITS: at most `parts` parts, `part`
// bytes each and `size` bytes in all, unpacked, in `folders` folders and `time` ms), counted as they unpack, whatever
// its directory says of them (org.statewalker.compare's reader of archives). A part's name
// must be a plain relative path (no leading `/`, no `\`, no `.`, `..`, `.git` or empty segment),
// and no two names may collide once normalised (Unicode NFC, and case-folded, as a case-insensitive
// file system would) nor be a part and a folder of other parts at once. A refused archive is
// refused whole, and the refusal names none of its parts.

import { openArchive, TooLarge } from "@statewalker/fragment.compare/archive";
import { type Zippable, zipSync } from "fflate";
import type { DocumentFormatApi, Parts } from "./api.js";

/** What an archive may hold (a test lowers them). A version is rebuilt and downloaded in memory:
 * its parts, the archive and its text form together are over three times `size`. */
export const LIMITS = {
  parts: 4000,
  folders: 500,
  part: 64 * 1024 * 1024,
  size: 100 * 1024 * 1024,
  time: 5000,
};
/** Every rebuilt entry's time (ZIP's epoch is 1980). */
const MTIME = new Date(Date.UTC(1980, 0, 1));

/** The longest and the deepest path of a part: every folder is a tree of its own. */
const MAX_PATH = 1000;
const MAX_DEPTH = 32;

/** Whether `path` may name a part (and so a path in a tree). */
export const safePart = (path: string) =>
  path !== "" &&
  path.length <= MAX_PATH &&
  path.split("/", MAX_DEPTH + 1).length <= MAX_DEPTH &&
  !path.startsWith("/") &&
  !path.includes("\\") &&
  path.split("/").every((s) => s !== "" && s !== "." && s !== ".." && s.toLowerCase() !== ".git");

/** A name as a case-insensitive, normalising file system would see it. */
const folded = (path: string) => path.normalize("NFC").toLowerCase();

class Refused extends Error {}

function unzip(bytes: Uint8Array, title: string): Parts {
  const seen = new Set<string>();
  const folders = new Set<string>();
  // by its own names: "__proto__" is a name as any other
  const parts: Parts = Object.create(null);
  try {
    // the reader also counts what is packed, and each part's asking
    const size = 2 * LIMITS.size + bytes.length;
    const archive = openArchive(bytes, { ...LIMITS, size });
    if (!archive) throw new Refused(`This is not a ${title} archive`);
    const names = archive.listed.filter((name) => !name.endsWith("/")); // a folder's own entry
    for (const name of names) {
      if (!safePart(name))
        throw new Refused(`The ${title} archive holds a part whose name is not a plain path`);
      const key = folded(name);
      if (seen.has(key)) throw new Refused(`The ${title} archive holds two parts of one name`);
      seen.add(key);
      for (let i = name.lastIndexOf("/"); i > 0; i = name.lastIndexOf("/", i - 1)) {
        if (folders.has(name.slice(0, i))) break;
        folders.add(name.slice(0, i));
      }
      if (folders.size > LIMITS.folders) throw new TooLarge();
    }
    let total = 0;
    for (const name of names) {
      const part = archive.read(name) as Uint8Array;
      total += part.length;
      if (part.length > LIMITS.part || total > LIMITS.size) throw new TooLarge();
      parts[name] = part;
    }
  } catch (e) {
    if (e instanceof TooLarge) throw new Error(`The ${title} archive is too large`);
    if (e instanceof Refused) throw new Error(e.message);
    throw new Error(`This is not a ${title} archive`);
  }
  // a part that is also a folder of other parts ("a" and "a/b")
  for (const key of seen) {
    const at = key.lastIndexOf("/");
    for (let i = at; i > 0; i = key.lastIndexOf("/", i - 1))
      if (seen.has(key.slice(0, i)))
        throw new Error(`The ${title} archive holds a part that is also a folder`);
  }
  return parts;
}

/** Media that is packed already: packing it again takes long and gains nothing. */
const PACKED = /\.(png|jpe?g|gif|webp|mp[34]|m4[av]|mov|zip|docx|xlsx|pptx)$/i;
/** The most packed well, in bytes: the smallest parts first, the rest packed fast. Some bytes
 * take fflate a quarter of a second a megabyte to pack well. */
const WELL = 4 * 1024 * 1024;

/** How well each part is packed, by the parts' names and sizes alone: a version always rebuilds to
 * the same bytes. */
function levels(parts: Parts): Map<string, 0 | 1 | 6> {
  const found = new Map<string, 0 | 1 | 6>();
  let well = 0;
  for (const [path, { length }] of Object.entries(parts).sort(
    ([a, x], [b, y]) => x.length - y.length || (a < b ? -1 : 1),
  )) {
    const packed = PACKED.test(path);
    if (!packed) well += length;
    found.set(path, packed ? 0 : well <= WELL ? 6 : 1);
  }
  return found;
}

function zip(parts: Parts, first: [string, 0 | 6][] = []): Uint8Array {
  // fflate writes the entries in the object's order: the ones the format wants first, then the
  // rest by path
  const ordered: Zippable = Object.create(null);
  for (const [path, level] of first) {
    const bytes = parts[path];
    if (bytes) ordered[path] = [bytes, { level, mtime: MTIME }];
  }
  const level = levels(parts);
  for (const [path, bytes] of Object.entries(parts).sort(([a], [b]) => (a < b ? -1 : 1)))
    if (!(path in ordered)) ordered[path] = [bytes, { level: level.get(path) ?? 1, mtime: MTIME }];
  return zipSync(ordered);
}

export const OOXML: DocumentFormatApi = {
  id: "ooxml",
  title: "Office Open XML",
  decompose: async (bytes) => unzip(bytes, "Office Open XML"),
  reconstruct: async (parts) => zip(parts, [["[Content_Types].xml", 6]]),
};

export const ODF: DocumentFormatApi = {
  id: "odf",
  title: "OpenDocument",
  decompose: async (bytes) => unzip(bytes, "OpenDocument"),
  reconstruct: async (parts) => zip(parts, [["mimetype", 0]]),
};

/** The extensions and MIME types each format takes. */
export const FORMATS = [
  {
    format: OOXML,
    extensions: [".docx", ".xlsx", ".pptx", ".docm", ".xlsm", ".pptm"],
    mime: [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ],
  },
  {
    format: ODF,
    extensions: [".odt", ".ods", ".odp", ".odg"],
    mime: [
      "application/vnd.oasis.opendocument.text",
      "application/vnd.oasis.opendocument.spreadsheet",
      "application/vnd.oasis.opendocument.presentation",
      "application/vnd.oasis.opendocument.graphics",
    ],
  },
] as const;

/** The shipped format of a file name, by its extension. */
export function formatFor(name: string): DocumentFormatApi | undefined {
  const lower = name.toLowerCase();
  return FORMATS.find((f) => f.extensions.some((x) => lower.endsWith(x)))?.format;
}
