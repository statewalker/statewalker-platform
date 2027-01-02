// The fragment's gateway to its own jobs.

import { declare } from "@statewalker/core.sdk";
import { ID } from "./api.js";
import type { TurnParams } from "./turn.js";

/** Its jobs, each its caller's. */
export interface Turns {
  start(title: string, params: TurnParams): Promise<string>;
}
export const TileJobs = declare(ID).adapter<Turns>("tile-jobs");
