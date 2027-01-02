// The fragment's server part, the package's `./server` entry: has a Worker of its own work on the
// files of one call (run-in.ts).

import { defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import type { LentFile } from "@statewalker/fragment.ocr/ranges";

import { decoder, encoder } from "./generated/codec.js";
import drawerSource, { id as drawerId } from "./generated/drawer.js";
import workerSource, { id as workerId } from "./generated/worker.js";

import { BY_PDFIUM, type Job, type Reason } from "./job.js";
import { runIn, unpacked } from "./run-in.js";
import { type ScanParams, SearchableFlow } from "./scan-job.js";
import type { PdfWorkApi, ScanJobsApi } from "./tokens.js";

const methods = {
  async run(context: ServerContext, file: LentFile, job: Job) {
    const byPdfium = BY_PDFIUM.includes(job.task.do);
    const pdfium =
      byPdfium && context.loader ? await context.shipped?.read("pdfium.wasm") : undefined;
    if (byPdfium && !pdfium) return { refused: { reason: "not-on-this-host" as const } };
    return runIn<Job["task"], Job["limits"], Reason>(
      context,
      file,
      job,
      {
        id: byPdfium ? drawerId : workerId,
        source: byPdfium ? drawerSource : workerSource,
        wasm: () => ({
          "jpeg-decoder.wasm": unpacked(decoder),
          "jpeg-encoder.wasm": unpacked(encoder),
          ...(pdfium ? { "pdfium.wasm": pdfium } : {}),
        }),
      },
      // each page is drawn, cut and read again
      job.task.do === "redact" ? 3 : 1,
    );
  },
  async start({ jobs }: ServerContext, title: string, params: ScanParams) {
    if (!jobs) throw new Error("This host runs no jobs");
    return jobs.start(SearchableFlow, { title, params, resources: [params.uri] });
  },
} satisfies ServerOf<PdfWorkApi & ScanJobsApi>;

/** Its Workflow's name is its identity on the hosts and in the jobs that store it. */
export const server = defineServer(methods, { workflows: { searchable: SearchableFlow } });
