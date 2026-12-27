// The Worker that takes the pictures out of one file, and is then ended (workers.ts loads it from
// src/generated/extractor.js, which scripts/build-reader.mjs makes of this file). It is given the
// file and nothing else: no binding, no network. A page is decoded when the one before was taken, so
// a file of a thousand pages takes the memory of one.

import { getDocumentProxy, registerImageDecoders } from "unpdf";
import { frame } from "./frames.js";
import { type Extract, LIMITS } from "./limits.js";
import { picturesOf } from "./pdf-pictures.js";
import { type Gray, NoPicture, pictureOf, smaller } from "./pixels.js";

async function* framesIn(ask: Extract, file: Uint8Array): AsyncGenerator<Uint8Array> {
  let pages: (n: number) => Gray[] | Promise<Gray[]>;
  let close: (() => Promise<void>) | undefined;
  if (ask.kind === "pdf") {
    registerImageDecoders();
    const pdf = await getDocumentProxy(file, {
      verbosity: 0,
      isOffscreenCanvasSupported: false,
      isImageDecoderSupported: false,
      maxImageSize: LIMITS.pixels,
    });
    // PDF.js keeps the file otherwise, and a host may use this Worker again
    close = () => pdf.loadingTask.destroy();
    pages = (n) => picturesOf(pdf, n, LIMITS);
  } else pages = () => [pictureOf(file, LIMITS.pixels)];
  try {
    for (const page of ask.pages) {
      const pictures = await pages(page);
      for (let picture = pictures.shift(); picture; picture = pictures.shift()) {
        const { width, height, data } = smaller(picture, LIMITS.recognized);
        yield* frame({ page, width, height }, data);
      }
      yield* frame({ page, end: true });
    }
  } finally {
    await close?.();
  }
}

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      const ask = JSON.parse(request.headers.get("x-ask") ?? "{}") as Extract;
      const frames = framesIn(ask, new Uint8Array(await request.arrayBuffer()));
      // the first now: a file that can't be read is answered as such
      let next: IteratorResult<Uint8Array> | undefined = await frames.next();
      const body = new ReadableStream<Uint8Array>(
        {
          async pull(controller) {
            const { done, value } = next ?? (await frames.next());
            next = undefined;
            if (done) controller.close();
            else controller.enqueue(value);
          },
          cancel: () => void frames.return(undefined),
        },
        { highWaterMark: 0 },
      );
      return new Response(body);
    } catch (e) {
      return new Response(String(e), { status: e instanceof NoPicture ? 422 : 500 });
    }
  },
};
