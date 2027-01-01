// A PDF protected with a password (AES-256, its keys from the host's secure random numbers). By
// pdf-lib and not by PDFium, which takes its keys from the clock and leaves the document's metadata
// in clear. pdf-lib encrypts streams alone, and writes most other objects into streams; the texts of
// those it does not are encrypted here.

import {
  PDFArray,
  PDFCatalog,
  PDFDict,
  PDFHeader,
  PDFHexString,
  PDFInvalidObject,
  PDFName,
  type PDFObject,
  PDFPageLeaf,
  PDFPageTree,
  PDFStream,
  PDFStreamWriter,
  PDFString,
} from "@cantoo/pdf-lib";
import { Refused, type Task } from "./job.js";
import { plain } from "./passwords.js";
import type { Source } from "./source.js";

const name = (text: string) => PDFName.of(text);

export async function protect(
  source: Source,
  { password, owner, print, copy }: Extract<Task, { do: "lock" }>,
): Promise<Uint8Array> {
  const { context, document, catalog } = source;
  // the trailer is never encrypted: what it says of the document goes into an object
  const { Info } = context.trailerInfo;
  if (Info instanceof PDFDict) context.trailerInfo.Info = context.register(Info);

  // PDF/A, which the metadata may claim, allows no password: the library would refuse
  const metadata = catalog.get(name("Metadata"));
  catalog.delete(name("Metadata"));
  document.encrypt({
    algorithm: "AES-256",
    userPassword: plain(password),
    ownerPassword: plain(owner || password),
    permissions: {
      ...(print ? { printing: "highResolution" } : {}),
      copying: copy,
      modifying: true,
      annotating: true,
      fillingForms: true,
      contentAccessibility: true,
      documentAssembly: true,
    },
  });
  if (metadata) catalog.set(name("Metadata"), metadata);

  const { security } = context;
  if (!security) throw new Error("This version of pdf-lib encrypts in another way");
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (ref === context.trailerInfo.Encrypt) continue;
    // the library would write it as it is
    if (object instanceof PDFInvalidObject) throw new Refused("damaged");
    // what is signed is not encrypted where it stands alone, as readers have it, and would tell who
    // signed: without its type, which it may leave out, it goes into a stream as the others do
    if (object instanceof PDFDict && context.lookup(object.get(name("Type"))) === name("Sig"))
      object.delete(name("Type"));
    const alone =
      object instanceof PDFStream ||
      object instanceof PDFCatalog ||
      object instanceof PDFPageTree ||
      object instanceof PDFPageLeaf ||
      ref.generationNumber !== 0;
    if (!alone) continue;
    const encrypt = security.getEncryptFn(ref.objectNumber, ref.generationNumber);
    const hidden = (bytes: Uint8Array) => PDFHexString.of(hex(encrypt(bytes)));
    const its = hide(object, hidden);
    if (its !== object) context.assign(ref, its);
  }
  // not by `save`, which puts nothing into streams for an old PDF/A; no protected file is one
  if (/^1\.[0-4]$/.test(context.header.getVersionString()))
    context.header = PDFHeader.forVersion(1, 7);
  return PDFStreamWriter.forContext(context, Number.POSITIVE_INFINITY).serializeToBuffer();
}

/** The object, each text in it encrypted. */
function hide(object: PDFObject, hidden: (bytes: Uint8Array) => PDFHexString): PDFObject {
  // a direct object holds no other twice, nor itself; deep ones are few
  if (object instanceof PDFString || object instanceof PDFHexString)
    return hidden(object.asBytes());
  const dict = object instanceof PDFStream ? object.dict : object;
  if (dict instanceof PDFDict)
    for (const [key, value] of dict.entries()) {
      const its = hide(value, hidden);
      if (its !== value) dict.set(key, its);
    }
  else if (dict instanceof PDFArray)
    dict.asArray().forEach((value, i) => {
      const its = hide(value, hidden);
      if (its !== value) dict.set(i, its);
    });
  return object;
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
