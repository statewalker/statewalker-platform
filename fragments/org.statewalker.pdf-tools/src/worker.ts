// The Worker that works on PDFs with pdf-lib (server.ts loads it from src/generated/worker.js, which
// scripts/build-worker.mjs makes of this file). It is given the bytes of the files it asks for, the
// JPEG codec, a font, and nothing else: no binding, no network.

import { WorkerEntrypoint } from "cloudflare:workers";
import type { FileWorker, RangeFile, Told } from "@statewalker/fragment.ocr/ranges-worker";
import { font } from "./generated/font.js";
import type { Job } from "./job.js";
import decoder from "./jpeg-decoder.wasm";
import encoder from "./jpeg-encoder.wasm";
import { serving } from "./serving.js";
import { work } from "./work.js";

export default class extends WorkerEntrypoint implements FileWorker {
  work(job: Job, size: number, get: RangeFile["get"], told: Told): Promise<void> {
    return serving(job, size, get, told, (read, give) =>
      work(job.task, job.sizes.length, read, job.limits, give, {
        codec: { decoder, encoder },
        font: Uint8Array.from(atob(font), (c) => c.charCodeAt(0)),
      }),
    );
  }
}
