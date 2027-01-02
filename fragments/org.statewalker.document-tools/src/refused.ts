import { RefusedBy } from "@statewalker/fragment.pdf-tools/tools-worker";
import type { Reason } from "./job.js";

/** A task that can't be done, said by the Worker. */
export class Refused extends RefusedBy<Reason> {}
