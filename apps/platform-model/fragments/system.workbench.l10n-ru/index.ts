// Sidecar of the workbench fragment: its Russian texts (messages.json), shipped apart from it.

import { defineSidecar } from "../../src/model/fragment.ts";
import { ID as WORKBENCH } from "../system.workbench/api.ts";
import messages from "./messages.json" with { type: "json" };

// language.svg: this language's badge, in place of the English one on View > Display Language…
export default defineSidecar({ of: WORKBENCH, locale: "ru", messages, assets: ["language.svg"] });
