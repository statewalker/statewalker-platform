// Sidecar of the workbench fragment: its Russian texts (messages.json), shipped apart from it.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";
import messages from "./messages.json" with { type: "json" };

// language.svg: this language's badge, in place of the English one on View > Display Language…
export default defineSidecar({ of: WORKBENCH, locale: "ru", messages, assets: ["language.svg"] });
