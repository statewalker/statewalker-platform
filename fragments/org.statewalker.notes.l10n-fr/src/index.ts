// Sidecar of the notes fragment: its French texts (messages.json), shipped apart from it.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as NOTES } from "@statewalker/fragment.notes/api";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: NOTES, locale: "fr", messages });
