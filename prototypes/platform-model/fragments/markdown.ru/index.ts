// Sidecar of the markdown fragment: its Russian texts (messages.json), shipped apart from it.

import { defineSidecar } from "../../src/model/fragment.ts";
import { MARKDOWN } from "../markdown/api.ts";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: MARKDOWN, locale: "ru", messages });
