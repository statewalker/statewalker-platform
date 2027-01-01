// The Worker that recognizes the text of one picture and is then ended (workers.ts loads it from
// src/generated/reader.js, which scripts/build-reader.mjs makes of this file). It is given gray
// pixels and the languages' models, and nothing else: no binding, no network.

import { type Answer, type Ask, LIMITS } from "./limits.js";
import { paragraphsOf, sureness } from "./paragraphs.js";
import { turnedBack } from "./places.js";
import { engineOf, read } from "./recognize.js";
import tesseract from "./tesseract-core.wasm";

async function answer(ask: Ask, body: Uint8Array): Promise<Answer> {
  const { width, height } = ask;
  let at = width * height;
  if (at > LIMITS.recognized) throw new Error("Too many pixels");
  const picture = { width, height, data: body.subarray(0, at) };
  let best: (Answer & { sure: number }) | undefined;
  for (const [language, size] of ask.languages) {
    const engine = await engineOf(tesseract, body.subarray(at, at + size));
    at += size;
    const its = read(engine, picture);
    const sure = sureness(its.words);
    if (best && sure <= best.sure) continue;
    const { paragraphs, lines } = paragraphsOf(its.words, its);
    best = { language, sure, paragraphs, lines: turnedBack(lines, its.turn) };
  }
  const { language, paragraphs = [], lines = [] } = best ?? {};
  // a few words don't tell a language
  return language && paragraphs.join(" ").length > 40
    ? { language, paragraphs, lines }
    : { paragraphs, lines };
}

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      const ask = JSON.parse(request.headers.get("x-ask") ?? "{}") as Ask;
      return Response.json(await answer(ask, new Uint8Array(await request.arrayBuffer())));
    } catch (e) {
      return new Response(String(e), { status: 500 });
    }
  },
};
