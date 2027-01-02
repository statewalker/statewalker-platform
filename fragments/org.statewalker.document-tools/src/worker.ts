// The Worker that makes PDFs (server.ts loads it from src/generated/worker.js, which
// scripts/build-worker.mjs makes of this file). It is given a text, its pictures, the fonts, and
// nothing else: no binding, no network.

import { WorkerEntrypoint } from "cloudflare:workers";
import type { FileWorker, RangeFile, Told } from "@statewalker/fragment.ocr/ranges-worker";
import { serving } from "@statewalker/fragment.pdf-tools/tools-worker";
import pdfMake from "pdfmake/build/pdfmake.js";
import { files, letters, monoLetters } from "./generated/fonts.js";
import type { Job, Piece } from "./job.js";
import { work } from "./work.js";

export default class extends WorkerEntrypoint implements FileWorker {
  work(job: Job, size: number, get: RangeFile["get"], told: Told): Promise<void> {
    return serving<Piece>(job, size, get, told, (read, give) =>
      work(job.task, read, job.limits, give, { pdfMake, fonts: { files, letters, monoLetters } }),
    );
  }
}
