// The Worker that works on pictures (server.ts loads it from src/generated/worker.js, which
// scripts/build-worker.mjs makes of this file). It is given the bytes of a picture, the codecs, a
// font, and nothing else: no binding, no network.

import { WorkerEntrypoint } from "cloudflare:workers";
import type { FileWorker, RangeFile, Told } from "@statewalker/fragment.ocr/ranges-worker";
import { serving } from "@statewalker/fragment.pdf-tools/tools-worker";
import { font } from "./generated/font.js";
import type { Job, Piece } from "./job.js";
import jpegDecoder from "./jpeg-decoder.wasm";
import jpegEncoder from "./jpeg-encoder.wasm";
import webpDecoder from "./webp-decoder.wasm";
import webpEncoder from "./webp-encoder.wasm";
import { work } from "./work.js";

export default class extends WorkerEntrypoint implements FileWorker {
  work(job: Job, size: number, get: RangeFile["get"], told: Told): Promise<void> {
    return serving<Piece>(job, size, get, told, (read, give) =>
      work(job.task, read, job.limits, give, {
        modules: { jpegDecoder, jpegEncoder, webpDecoder, webpEncoder },
        font: () => Uint8Array.from(atob(font), (c) => c.charCodeAt(0)),
      }),
    );
  }
}
