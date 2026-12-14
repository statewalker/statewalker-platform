// Sidecar of the workbench fragment: its German texts (messages.json), shipped apart from it.

import { defineSidecar } from "../../src/model/fragment.ts";
import { ID as WORKBENCH } from "../system.workbench/api.ts";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: WORKBENCH, locale: "de", messages });
