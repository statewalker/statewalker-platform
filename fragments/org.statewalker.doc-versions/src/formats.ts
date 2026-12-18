// The formats this fragment ships (statewalker/statewalker-root#863): OOXML (.docx, .xlsx, .pptx)
// and ODF (.odt, .ods, .odp), both ZIP archives of XML parts and media, taken apart and put back
// together with fflate (no Node API: it runs on every host). Rebuilt archives are deterministic
// (a fixed time on every entry), so one version always rebuilds to the same bytes; ODF's
// `mimetype` comes first and is stored, as its readers require. A part's name must be a plain
// relative path (no `..`, no leading `/`, no empty segment); an archive with more than MAX_PARTS
// parts or MAX_SIZE bytes unpacked is refused before it is unpacked.

import { type Unzipped, unzipSync, type ZipInputFile, zipSync } from "fflate";
import type { DocumentFormatApi, Parts } from "./api.js";

export const MAX_PARTS = 10_000;
export const MAX_SIZE = 256 * 1024 * 1024;
/** Every rebuilt entry's time (ZIP's epoch is 1980). */
const MTIME = new Date(Date.UTC(1980, 0, 1));

/** Whether `path` may name a part (and so a path in a tree). */
export const safePart = (path: string) =>
  path !== "" &&
  !path.startsWith("/") &&
  path.split("/").every((s) => s !== "" && s !== "." && s !== ".." && s !== ".git");

function unzip(bytes: Uint8Array, title: string): Parts {
  let count = 0;
  let size = 0;
  let unzipped: Unzipped;
  try {
    unzipped = unzipSync(bytes, {
      filter: (f) => {
        if (f.name.endsWith("/")) return false; // a folder's own entry
        count += 1;
        size += f.originalSize;
        if (count > MAX_PARTS || size > MAX_SIZE)
          throw new RangeError(`The ${title} archive is too large`);
        if (!safePart(f.name)) throw new RangeError(`The ${title} archive names a part "${f.name}"`);
        return true;
      },
    });
  } catch (e) {
    if (e instanceof RangeError) throw new Error(e.message);
    throw new Error(`This is not a ${title} archive`);
  }
  return unzipped;
}

function zip(parts: Parts, first: [string, number][] = []): Uint8Array {
  // fflate writes the entries in the object's order: the ones the format wants first, then the
  // rest by path
  const ordered: Record<string, [Uint8Array, { level?: 0 | 6; mtime: Date }]> = {};
  for (const [path, level] of first)
    if (parts[path]) ordered[path] = [parts[path], { level: level as 0 | 6, mtime: MTIME }];
  for (const path of Object.keys(parts).sort())
    if (!(path in ordered)) ordered[path] = [parts[path] as Uint8Array, { mtime: MTIME }];
  return zipSync(ordered as Record<string, ZipInputFile>);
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
