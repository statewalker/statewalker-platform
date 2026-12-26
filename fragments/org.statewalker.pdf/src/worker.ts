// The Worker that reads one PDF and is then ended (server.ts loads it from src/generated/reader.js,
// which scripts/build-reader.mjs makes of this file). It is given the ranges of the PDF it asks for
// and nothing else: no binding, no network.

import { WorkerEntrypoint } from "cloudflare:workers";
import {
  type FileWorker,
  type RangeFile,
  type Told,
  working,
} from "@statewalker/fragment.ocr/ranges-worker";
import type { Limits } from "./pages.js";
import { pagesOf, Refused } from "./read.js";

export default class extends WorkerEntrypoint implements FileWorker {
  work(limits: Limits, size: number, get: RangeFile["get"], told: Told): Promise<void> {
    return working(size, get, told, async (file, send) => {
      try {
        const text = JSON.stringify(await pagesOf(file, limits));
        await send({}, new TextEncoder().encode(text));
      } catch (e) {
        await send({ reason: e instanceof Refused ? e.reason : "damaged" });
      }
    });
  }
}
