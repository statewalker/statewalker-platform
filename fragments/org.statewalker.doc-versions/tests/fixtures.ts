// Documents for the tests (statewalker/statewalker-root#863): a .docx (OOXML) and an .odt (ODF)
// built here as the office suites write them, ZIP archives of XML parts and media, with fflate.

import { strToU8, unzipSync, zipSync } from "fflate";

const DOCX_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
const DOCX_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

/** A paragraph per line of `text`, in WordprocessingML. */
const documentXml = (text: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${text
    .split("\n")
    .map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`)
    .join("")}</w:body></w:document>`;

export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

/** A .docx whose body is `text`; `media` adds word/media/image1.png, `styles` word/styles.xml. */
export function docx(text: string, o: { media?: boolean; styles?: string } = {}): Uint8Array {
  const parts: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(DOCX_TYPES),
    "_rels/.rels": strToU8(DOCX_RELS),
    "word/document.xml": strToU8(documentXml(text)),
    "word/styles.xml": strToU8(`<w:styles>${o.styles ?? "plain"}</w:styles>`),
  };
  if (o.media) parts["word/media/image1.png"] = PNG;
  return zipSync(parts);
}

const ODT_MIME = "application/vnd.oasis.opendocument.text";

/** An .odt whose body is `text`, its `mimetype` first and stored, as ODF says. */
export function odt(text: string): Uint8Array {
  return zipSync({
    mimetype: [strToU8(ODT_MIME), { level: 0 }],
    "content.xml": strToU8(
      `<office:document-content><office:body><office:text>${text
        .split("\n")
        .map((p) => `<text:p>${p}</text:p>`)
        .join("")}</office:text></office:body></office:document-content>`,
    ),
    "styles.xml": strToU8("<office:document-styles/>"),
    "META-INF/manifest.xml": strToU8(`<manifest:manifest/>`),
  });
}

/** An archive's parts, by path. */
export const partsOf = (zip: Uint8Array) => unzipSync(zip);

/** The body text of a .docx, its paragraphs one per line. */
export function textOfDocx(zip: Uint8Array): string {
  const xml = new TextDecoder().decode(unzipSync(zip)["word/document.xml"]);
  return [...xml.matchAll(/<w:t>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("\n");
}

export const base64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
export const fromBase64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));
