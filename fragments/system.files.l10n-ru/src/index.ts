// Sidecar of the files fragment: its Russian texts (messages.json), shipped apart from it.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as FILES } from "@statewalker/system.files/api";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: FILES, locale: "ru", messages });
