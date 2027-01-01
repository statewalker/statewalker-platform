// A PDF's password: set on a copy of it, or taken off one, by PDFium. Everything else of the PDF
// stays as it is.

import { Refused, type Task } from "./job.js";
import type { Limits } from "./limits.js";
import { written } from "./page-list.js";
import { opened, plain } from "./pdfium.js";
import type { Made } from "./work.js";

/** What a PDF lets those do who did not open it with the password that lifts its limits, by the bits
 * of its own table: to print, as it is or coarsely; to copy. */
const PRINT = 4 | 2048;
const COPY = 16;
/** And to change it in any way. */
const CHANGE = 8 | 32 | 256 | 1024;
/** All of them, and those that stand for nothing. */
const ALL = 0xfffffffc;

export async function lock(
  bytes: Uint8Array,
  task: Extract<Task, { do: "lock" | "unlock" }>,
  limits: Limits,
  module: WebAssembly.Module,
  take: (made: Made) => Promise<void>,
): Promise<number> {
  const locks = task.do === "lock";
  const { its, document, pages, bytesAt, room } = await opened(
    bytes,
    module,
    locks ? {} : { password: task.password, closed: "wrong-password" },
  );
  const has = its.EPDF_IsEncrypted(document);
  if (locks) {
    // one that opens by itself may have limits, which are not ours to lift
    if (has) throw new Refused("protected");
    const may = ALL & ~(task.print ? 0 : PRINT) & ~(task.copy ? 0 : COPY);
    const password = plain(task.password);
    if (!its.EPDF_SetEncryption(document, password, plain(task.owner) || password, may))
      throw new Refused("damaged");
  } else {
    if (!has) throw new Refused("not-protected");
    const may = its.FPDF_GetDocUserPermissions(document);
    const limited = [PRINT, COPY, CHANGE].some((bits) => (may & bits) !== bits);
    if (limited && !its.EPDF_IsOwnerUnlocked(document)) throw new Refused("limited");
    if (!its.EPDF_RemoveEncryption(document)) throw new Refused("damaged");
  }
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
