// Sidecar of the explorer fragment: its French texts (messages.json), shipped apart from it.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as EXPLORER } from "@statewalker/system.explorer/api";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: EXPLORER, locale: "fr", messages });
