// PDFs for the tests, and what they hold as PDF.js, another reader, sees it.

import {
  PDFDocument,
  PDFHexString,
  PDFName,
  type PDFPage,
  PDFString,
  StandardFonts,
} from "@cantoo/pdf-lib";
import { getResolvedPDFJS } from "unpdf";

export const name = (text: string) => PDFName.of(text);

/** A PDF of so many pages, each saying "<word> <n>", with `more` done to it. */
export async function pdf(
  word: string,
  count: number,
  more?: (document: PDFDocument, pages: PDFPage[]) => void | Promise<void>,
  save: Parameters<PDFDocument["save"]>[0] = {},
): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const pages = Array.from({ length: count }, (_, i) => {
    const page = document.addPage([300 + i, 400]);
    page.drawText(`${word} ${i + 1}`, { x: 20, y: 200, size: 20, font });
    return page;
  });
  await more?.(document, pages);
  return document.save(save);
}

/** A link on `from`, to a page or a name. */
export function link(document: PDFDocument, from: PDFPage, to: PDFPage | string, action = false) {
  const { context } = document;
  const dest =
    typeof to === "string" ? PDFString.of(to) : context.obj([to.ref, name("XYZ"), null, 100, null]);
  const annotation = context.register(
    context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: [0, 0, 50, 50],
      ...(action ? { A: { S: "GoTo", D: dest } } : { Dest: dest }),
    }),
  );
  from.node.addAnnot(annotation);
  return annotation;
}

/** Bookmarks, one under the other. */
export function bookmarks(document: PDFDocument, entries: [string, PDFPage][]) {
  const { context } = document;
  const refs = entries.map(() => context.nextRef());
  const root = context.nextRef();
  entries.forEach(([title, page], i) => {
    const [before, after] = [refs[i - 1], refs[i + 1]];
    context.assign(
      refs[i] as never,
      context.obj({
        Title: PDFHexString.fromText(title),
        Parent: root,
        Dest: [page.ref, name("Fit")],
        ...(before ? { Prev: before } : {}),
        ...(after ? { Next: after } : {}),
      }),
    );
  });
  context.assign(
    root,
    context.obj({ First: refs[0] as never, Last: refs.at(-1) as never, Count: refs.length }),
  );
  document.catalog.set(name("Outlines"), root);
}

/** What PDF.js sees: each page's text, size, turn and where its links lead; bookmarks; fields. */
export async function seen(bytes: Uint8Array) {
  const { getDocument } = await getResolvedPDFJS();
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  const document = await task.promise;
  const pageOf = async (dest: unknown) => {
    const target = typeof dest === "string" ? await document.getDestination(dest) : dest;
    return Array.isArray(target) && target[0] ? (await document.getPageIndex(target[0])) + 1 : null;
  };
  const pages = [];
  for (let n = 1; n <= document.numPages; n++) {
    const page = await document.getPage(n);
    const text = (await page.getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join("");
    const annotations = await page.getAnnotations();
    pages.push({
      text,
      width: (page.view[2] ?? 0) - (page.view[0] ?? 0),
      turn: page.rotate,
      links: await Promise.all(
        annotations.filter((a) => a.subtype === "Link").map((a) => pageOf(a.dest)),
      ),
      fields: annotations
        .filter((a) => a.subtype === "Widget")
        .map((a) => `${a.fieldName}=${a.fieldValue}`),
    });
  }
  type Entry = { title: string; dest: unknown; items: Entry[] };
  const row = async (entries: Entry[]): Promise<unknown[]> =>
    Promise.all(
      entries.map(async ({ title, dest, items }) =>
        items.length ? [title, await pageOf(dest), await row(items)] : [title, await pageOf(dest)],
      ),
    );
  const outline = await row(((await document.getOutline()) ?? []) as Entry[]);
  const info = (await document.getMetadata()).info as { Title?: string };
  await task.destroy();
  return { pages, outline, title: info.Title };
}
export const textsOf = async (bytes: Uint8Array) => (await seen(bytes)).pages.map((p) => p.text);

/** Everything a PDF holds, its streams unpacked: what is left out must not be in it. */
export async function inside(bytes: Uint8Array): Promise<string> {
  const { decodePDFRawStream, PDFRawStream } = await import("@cantoo/pdf-lib");
  const document = await PDFDocument.load(bytes);
  return document.context
    .enumerateIndirectObjects()
    .map(([, object]) => {
      if (!(object instanceof PDFRawStream)) return object.toString();
      const filter = String(object.dict.get(name("Filter")) ?? "");
      const plain = object.contents.length > 0 && /^(\/FlateDecode)?$/.test(filter);
      const data = plain ? decodePDFRawStream(object).decode() : [];
      return `${object.dict.toString()}${Buffer.from(data).toString("latin1")}`;
    })
    .join("\n");
}
/** As pdf-lib writes a text on a page. */
export const hex = (text: string) => Buffer.from(text).toString("hex").toUpperCase();

/** What draws a page. */
export async function drawingOf(document: PDFDocument, at: number): Promise<string> {
  const { decodePDFRawStream, PDFArray, PDFRawStream } = await import("@cantoo/pdf-lib");
  const contents = document.getPage(at).node.Contents();
  const all = contents instanceof PDFArray ? contents.asArray() : [contents];
  return all
    .map((each) => document.context.lookup(each))
    .map((its) =>
      its instanceof PDFRawStream
        ? Buffer.from(decodePDFRawStream(its).decode()).toString("latin1")
        : "",
    )
    .join("\n");
}
