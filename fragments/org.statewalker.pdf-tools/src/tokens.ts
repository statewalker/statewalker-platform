// The fragment's gateway to its own server part.

import { declare } from "@statewalker/core.sdk";
import { ID } from "./api.js";
import type { Reason, Task } from "./job.js";
import type { WorkApi } from "./lend.js";
import type { Limits } from "./limits.js";
import type { ScanParams } from "./scan-job.js";

const { adapter } = declare(ID);

export type PdfWorkApi = WorkApi<Task, Limits, Reason>;
export const PdfWork = adapter<PdfWorkApi>("work");

/** Its jobs, each its caller's. */
export interface ScanJobsApi {
  start(title: string, params: ScanParams): Promise<string>;
}
export const ScanJobs = adapter<ScanJobsApi>("scan-jobs");
