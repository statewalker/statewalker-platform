// The fragment's gateway to its own server part.

import { declare } from "@statewalker/core.sdk";
import type { WorkApi } from "@statewalker/fragment.pdf-tools/tools";
import { ID } from "./api.js";
import type { Reason, Task } from "./job.js";
import type { Limits } from "./limits.js";

const { adapter } = declare(ID);

export type PictureWorkApi = WorkApi<Task, Limits, Reason>;
export const PictureWork = adapter<PictureWorkApi>("work");
