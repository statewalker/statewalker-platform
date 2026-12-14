// Sidecar of the markdown fragment: its Russian texts (messages.json), shipped apart from it.

import { defineSidecar } from "../../src/model/fragment.ts";
import { ID as MARKDOWN } from "../org.statewalker.markdown/api.ts";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: MARKDOWN, locale: "ru", messages });
