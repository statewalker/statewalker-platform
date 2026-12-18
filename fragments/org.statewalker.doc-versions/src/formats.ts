// The formats this fragment ships (statewalker/statewalker-root#863): OOXML (.docx, .xlsx, .pptx)
// and ODF (.odt, .ods, .odp), both ZIP archives of XML parts and media, taken apart and put back
// together with fflate (no Node API: it runs on every host). Rebuilt archives are deterministic
// (a fixed time on every entry), so one version always rebuilds to the same bytes; ODF's
// `mimetype` comes first and is stored, as its readers require.
//
// An archive is untrusted: it is checked before anything of it is unpacked, against its own
// directory (LIMITS: at most `parts` parts, `part` bytes each and `size` bytes in all, unpacked),
// and again after, against the bytes it really unpacked to (a header that lies). A part's name
// must be a plain relative path (no leading `/`, no `\`, no `.`, `..`, `.git` or empty segment),
// and no two names may collide once normalised (Unicode NFC, and case-folded, as a case-insensitive
// file system would) nor be a part and a folder of other parts at once. A refused archive is
// refused whole, and the refusal names none of its parts.

import { type Unzipped, unzipSync, type Zippable, zipSync } from "fflate";
import type { DocumentFormatApi, Parts } from "./api.js";

/** What an archive may hold (a test lowers them). */
export const LIMITS = { parts: 10_000, part: 64 * 1024 * 1024, size: 256 * 1024 * 1024 };
/** Every rebuilt entry's time (ZIP's epoch is 1980). */
const MTIME = new Date(Date.UTC(1980, 0, 1));

/** Whether `path` may name a part (and so a path in a tree). */
export const safePart = (path: string) =>
  path !== "" &&
  !path.startsWith("/") &&
  !path.includes("\\") &&
  path.split("/").every((s) => s !== "" && s !== "." && s !== ".." && s.toLowerCase() !== ".git");

/** A name as a case-insensitive, normalising file system would see it. */
const folded = (path: string) => path.normalize("NFC").toLowerCase();

class Refused extends Error {}

function unzip(bytes: Uint8Array, title: string): Parts {
  let count = 0;
  let size = 0;
  const seen = new Set<string>();
  let unzipped: Unzipped;
  const tooLarge = () => new Refused(`The ${title} archive is too large`);
  try {
    unzipped = unzipSync(bytes, {
      filter: (f) => {
        if (f.name.endsWith("/")) return false; // a folder's own entry
        count += 1;
        size += f.originalSize;
        if (count > LIMITS.parts || size > LIMITS.size || f.originalSize > LIMITS.part)
          throw tooLarge();
        if (!safePart(f.name))
          throw new Refused(`The ${title} archive holds a part whose name is not a plain path`);
        const key = folded(f.name);
        if (seen.has(key)) throw new Refused(`The ${title} archive holds two parts of one name`);
        seen.add(key);
        return true;
      },
    });
  } catch (e) {
    if (e instanceof Refused) throw new Error(e.message);
    throw new Error(`This is not a ${title} archive`);
  }
  // what it really unpacked to, whatever its directory said
  let total = 0;
  for (const part of Object.values(unzipped)) {
    total += part.length;
    if (part.length > LIMITS.part || total > LIMITS.size) throw new Error(tooLarge().message);
  }
  // a part that is also a folder of other parts ("a" and "a/b")
  for (const key of seen) {
    const at = key.lastIndexOf("/");
    for (let i = at; i > 0; i = key.lastIndexOf("/", i - 1))
      if (seen.has(key.slice(0, i)))
        throw new Error(`The ${title} archive holds a part that is also a folder`);
  }
  return unzipped;
}

function zip(parts: Parts, first: [string, number][] = []): Uint8Array {
  // fflate writes the entries in the object's order: the ones the format wants first, then the
  // rest by path
  const ordered: Zippable = {};
  for (const [path, level] of first) {
    const bytes = parts[path];
    if (bytes) ordered[path] = [bytes, { level: level as 0 | 6, mtime: MTIME }];
  }
  for (const [path, bytes] of Object.entries(parts).sort(([a], [b]) => (a < b ? -1 : 1)))
    if (!(path in ordered)) ordered[path] = [bytes, { mtime: MTIME }];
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
