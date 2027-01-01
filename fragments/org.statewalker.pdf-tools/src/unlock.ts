// A PDF without its password, by PDFium, which knows every kind of protection. Everything else of the
// PDF stays as it is.

import { Refused } from "./job.js";
import type { Limits } from "./limits.js";
import { written } from "./page-list.js";
import { opened } from "./pdfium.js";
import type { Made } from "./work.js";

/** What a PDF lets those do who did not open it with the password that lifts its limits, by the bits
 * of its own table: to print, as it is or coarsely; to copy; to change it in any way. */
const RIGHTS = [4 | 2048, 16, 8 | 32 | 256 | 1024];

export async function unlock(
  bytes: Uint8Array,
  password: string,
  limits: Limits,
  module: WebAssembly.Module,
  take: (made: Made) => Promise<void>,
): Promise<number> {
  const { its, document, pages, bytesAt, room } = await opened(bytes, module, {
    password,
    closed: "wrong-password",
  });
  if (!its.EPDF_IsEncrypted(document)) throw new Refused("not-protected");
  const may = its.FPDF_GetDocUserPermissions(document);
  const limited = RIGHTS.some((bits) => (may & bits) !== bits);
  if (limited && !its.EPDF_IsOwnerUnlocked(document)) throw new Refused("limited");
  if (!its.EPDF_RemoveEncryption(document)) throw new Refused("damaged");
  const writer = its.PDFiumExt_OpenFileWriter();
  its.PDFiumExt_SaveAsCopy(document, writer);
  const size = its.PDFiumExt_GetFileWriterSize(writer);
  if (!size) throw new Refused("damaged");
  if (size > limits.made) throw new Refused("too-large");
  const at = room(size);
  its.PDFiumExt_GetFileWriterData(writer, at, size);
  const all = written(Array.from({ length: pages }, (_, i) => i + 1));
  await take({ part: 0, pages: all, count: pages, bytes: bytesAt(at, size) });
  return pages;
}
