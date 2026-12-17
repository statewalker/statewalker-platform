// Sidecar of the image fragment: its Russian texts (messages.json), shipped apart from it.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as IMAGE } from "@statewalker/fragment.image/api";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: IMAGE, locale: "ru", messages });
