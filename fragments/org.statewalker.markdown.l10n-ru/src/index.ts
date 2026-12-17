// Sidecar of the markdown fragment: its Russian texts (messages.json), shipped apart from it.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as MARKDOWN } from "@statewalker/fragment.markdown/api";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: MARKDOWN, locale: "ru", messages });
