// The Worker that reads one PDF and is then ended (server.ts loads it from src/generated/reader.js,
// which scripts/build-reader.mjs makes of this file). It is given the PDF and nothing else: no
// binding, no network.

import { getDocumentProxy } from "unpdf";
import { LIMITS } from "./pages.js";
import { pagesOf, Refused } from "./read.js";

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      const limits = { ...LIMITS, ...JSON.parse(request.headers.get("x-limits") ?? "{}") };
      const bytes = new Uint8Array(await request.arrayBuffer());
      return Response.json(await pagesOf(getDocumentProxy, bytes, limits));
    } catch (e) {
      return new Response(e instanceof Refused ? e.reason : "damaged", { status: 422 });
    }
  },
};
