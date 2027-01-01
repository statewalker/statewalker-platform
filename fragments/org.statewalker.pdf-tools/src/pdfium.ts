// PDFium (WebAssembly), with a PDF open in it: it draws pages (draw.ts) and opens what has a password (unlock.ts).

import { init } from "@embedpdf/pdfium";
import { Refused } from "./job.js";
import { plain } from "./passwords.js";

/** What FPDF_GetLastError says of a PDF whose password it was not given. */
const PASSWORD = 4;

/** Opens a PDF. `closed`: why it can't be when it asks for another password. */
export async function opened(
  bytes: Uint8Array,
  module: WebAssembly.Module,
  { password = "", closed = "protected" as "protected" | "wrong-password" } = {},
) {
  const its = await init({
    locateFile: (file: string) => file,
    instantiateWasm(
      imports: WebAssembly.Imports,
      made: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
    ) {
      void WebAssembly.instantiate(module, imports).then((instance) => made(instance, module));
      return {};
    },
  } as never);
  its.PDFiumExt_Init();
  // it grows, and is another then: read each time
  const memory = its.pdfium as unknown as { HEAPU8: Uint8Array };
  const { malloc } = (its.pdfium as unknown as { wasmExports: { malloc(size: number): number } })
    .wasmExports;
  const room = (size: number) => {
    const at = malloc(size || 1);
    if (!at) throw new Refused("too-large");
    return at;
  };
  const at = room(bytes.length);
  memory.HEAPU8.set(bytes, at);
  // as it was typed, then as PDFs of our time have it written
  const document =
    its.FPDF_LoadMemDocument(at, bytes.length, password) ||
    its.FPDF_LoadMemDocument(at, bytes.length, plain(password));
  if (!document) throw new Refused(its.FPDF_GetLastError() === PASSWORD ? closed : "damaged");
  const pages = its.FPDF_GetPageCount(document);
  if (!pages) throw new Refused("damaged");
  return {
    its,
    document,
    pages,
    /** A copy of a part of its memory. */
    bytesAt: (at: number, size: number) => memory.HEAPU8.slice(at, at + size),
    /** Writes into it. */
    put: (at: number, its: Uint8Array) => memory.HEAPU8.set(its, at),
    room,
  };
}
