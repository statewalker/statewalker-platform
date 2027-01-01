// The fragment's server part, the package's `./server` entry: has a Worker of its own make one PDF
// (org.statewalker.pdf-tools' run-in.ts).

import { defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import type { LentFile } from "@statewalker/fragment.ocr/ranges";
import { runIn } from "@statewalker/fragment.pdf-tools/tools-server";

import code, { id } from "./generated/worker.js";

import type { Job, Reason } from "./job.js";
import type { DocumentWorkApi } from "./tokens.js";

const methods = {
  run: (context: ServerContext, file: LentFile, job: Job) =>
    runIn<Job["task"], Job["limits"], Reason>(context, file, job, { id, source: code }),
} satisfies ServerOf<DocumentWorkApi>;

export const server = defineServer(methods);
