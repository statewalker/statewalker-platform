// Sidecar of the hello fragment: its French texts (messages.json), shipped apart from it.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as HELLO } from "@statewalker/fragment.hello/api";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: HELLO, locale: "fr", messages });
