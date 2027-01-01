// The Worker that draws pages with PDFium (server.ts loads it from src/generated/drawer.js, which
// scripts/build-worker.mjs makes of this file). PDFium itself comes from what the application ships.

import { WorkerEntrypoint } from "cloudflare:workers";
import type { FileWorker, RangeFile, Told } from "@statewalker/fragment.ocr/ranges-worker";
import { draw } from "./draw.js";
import type { Job } from "./job.js";
import { jpegOf } from "./jpeg.js";
import decoder from "./jpeg-decoder.wasm";
import encoder from "./jpeg-encoder.wasm";
import pdfium from "./pdfium.wasm";
import { serving } from "./serving.js";

export default class extends WorkerEntrypoint implements FileWorker {
  work(job: Job, size: number, get: RangeFile["get"], told: Told): Promise<void> {
    const { task, limits } = job;
    return serving(job, size, get, told, async (read, give) => {
      if (task.do !== "draw") throw new Error("This Worker draws pages only");
      let codec: ReturnType<typeof jpegOf> | undefined;
      const jpeg = () => {
        codec ??= jpegOf({ decoder, encoder });
        return codec;
      };
      return draw(await read(0), task, limits, pdfium, jpeg, give);
    });
  }
}
