// Sidecar of the workbench fragment: its German texts (messages.json), shipped apart from it.

import { defineSidecar } from "../../src/model/fragment.ts";
import { ID as WORKBENCH } from "../system.workbench/api.ts";
import messages from "./messages.json" with { type: "json" };

// language.svg: this language's badge, in place of the English one on View > Display Language…
export default defineSidecar({ of: WORKBENCH, locale: "de", messages, assets: ["language.svg"] });
