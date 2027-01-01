// The fragment's gateway to its own server part.

import { declare } from "@statewalker/core.sdk";
import { ID } from "./api.js";
import type { Reason, Task } from "./job.js";
import type { WorkApi } from "./lend.js";
import type { Limits } from "./limits.js";

const { adapter } = declare(ID);

export type PdfWorkApi = WorkApi<Task, Limits, Reason>;
export const PdfWork = adapter<PdfWorkApi>("work");
