// The Worker that recognizes the text of one file's pictures and is then ended (server.ts loads it
// from src/generated/reader.js, which scripts/build-reader.mjs makes of this file). It is given the
// file and the languages' models, and nothing else: no binding, no network.

import type { OCREngine } from "tesseract-wasm";
import { extractImages, getDocumentProxy } from "unpdf";
import { type Answer, type Ask, LIMITS } from "./limits.js";
import { paragraphsOf, sureness, type Word } from "./paragraphs.js";
import { type Gray, grayFrom, NoPicture, pictureOf } from "./pixels.js";
import { engineOf, read } from "./recognize.js";
import tesseract from "./tesseract-core.wasm";

/** The pictures of a PDF's page, from its top down, those one below the other put together: a
 * scanner may store a page in strips. */
async function picturesOf(pdf: Awaited<ReturnType<typeof getDocumentProxy>>, page: number) {
  const found = (await extractImages(pdf, page))
    .filter(({ width, height }) => width * height <= LIMITS.pixels)
    .sort((a, b) => b.bounds.y + b.bounds.height - (a.bounds.y + a.bounds.height));
  const pictures: Gray[] = [];
  let before: (typeof found)[number] | undefined;
  for (const image of found) {
    const gray = grayFrom(image.data, image.width, image.height, 4);
    const last = pictures.at(-1);
    const strip =
      last &&
      before &&
      last.width === gray.width &&
      last.data.length + gray.data.length <= LIMITS.pixels &&
      Math.abs(before.bounds.x - image.bounds.x) < 1 &&
      Math.abs(before.bounds.y - (image.bounds.y + image.bounds.height)) < 1;
    if (strip) {
      const data = new Uint8Array(last.data.length + gray.data.length);
      data.set(last.data);
      data.set(gray.data, last.data.length);
      pictures[pictures.length - 1] = { ...last, height: last.height + gray.height, data };
    } else pictures.push(gray);
    before = image;
  }
  return pictures;
}

async function answer(ask: Ask, body: Uint8Array): Promise<Answer> {
  const until = Date.now() + ask.share;
  let at = ask.size;
  const file = body.slice(0, at);
  const engines: [string, OCREngine][] = [];
  for (const [language, size] of ask.languages) {
    engines.push([language, await engineOf(tesseract, body.subarray(at, at + size))]);
    at += size;
  }
  const pdf =
    ask.kind === "pdf"
      ? await getDocumentProxy(file, {
          verbosity: 0,
          isOffscreenCanvasSupported: false,
          isImageDecoderSupported: false,
        })
      : undefined;

  let language = engines.length === 1 ? engines[0]?.[0] : undefined;
  const pages: Answer["pages"] = [];
  for (const n of ask.pages) {
    if (pages.length && Date.now() > until) break;
    const paragraphs: string[] = [];
    const pictures = pdf ? await picturesOf(pdf, n) : [pictureOf(file, LIMITS.pixels)];
    for (const picture of pictures) {
      let best: { language: string; words: Word[]; sure: number } | undefined;
      for (const [name, engine] of engines) {
        if (language && name !== language) continue;
        const words = read(engine, picture);
        const sure = sureness(words);
        if (!best || sure > best.sure) best = { language: name, words, sure };
      }
      if (!best) continue;
      const text = paragraphsOf(best.words);
      paragraphs.push(...text);
      // the file's language is that of the first picture with a few words
      if (!language && text.join(" ").length > 40) language = best.language;
    }
    pages.push([n, paragraphs]);
    if (pdf) (await pdf.getPage(n)).cleanup();
  }
  return { ...(language ? { language } : {}), pages };
}

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      const ask = JSON.parse(request.headers.get("x-ask") ?? "{}") as Ask;
      return Response.json(await answer(ask, new Uint8Array(await request.arrayBuffer())));
    } catch (e) {
      return new Response(String(e), { status: e instanceof NoPicture ? 422 : 500 });
    }
  },
};
