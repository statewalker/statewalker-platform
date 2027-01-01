// The Worker that has PDFium draw pages and take passwords off (server.ts loads it from src/generated/drawer.js, which
// scripts/build-worker.mjs makes of this file). PDFium itself comes from what the application ships.

import { WorkerEntrypoint } from "cloudflare:workers";
import type { FileWorker, RangeFile, Told } from "@statewalker/fragment.ocr/ranges-worker";
import { draw } from "./draw.js";
import type { Job } from "./job.js";
import { jpegOf } from "./jpeg.js";
import decoder from "./jpeg-decoder.wasm";
import encoder from "./jpeg-encoder.wasm";
import pdfium from "./pdfium.wasm";
import { redact } from "./redact.js";
import { serving } from "./serving.js";
import { unlock } from "./unlock.js";

export default class extends WorkerEntrypoint implements FileWorker {
  work(job: Job, size: number, get: RangeFile["get"], told: Told): Promise<void> {
    const { task, limits } = job;
    return serving(job, size, get, told, async (read, give) => {
      if (task.do === "unlock") return unlock(await read(0), task.password, limits, pdfium, give);
      let codec: ReturnType<typeof jpegOf> | undefined;
      const jpeg = () => {
        codec ??= jpegOf({ decoder, encoder });
        return codec;
      };
      if (task.do === "redact") return redact(await read(0), task, limits, pdfium, jpeg, give);
      if (task.do !== "draw") throw new Error(`Not done by this Worker: ${task.do}`);
      return draw(await read(0), task, limits, pdfium, jpeg, give);
    });
  }
}
