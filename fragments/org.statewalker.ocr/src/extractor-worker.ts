// The Worker that takes the pictures out of one file, and is then ended (workers.ts loads it from
// src/generated/extractor.js, which scripts/build-reader.mjs makes of this file).

import { WorkerEntrypoint } from "cloudflare:workers";
import { work } from "./extractor.js";
import type { FileWorker } from "./ranges-worker.js";

export default class extends WorkerEntrypoint implements FileWorker {
  work(...args: Parameters<typeof work>): Promise<void> {
    return work(...args);
  }
}
