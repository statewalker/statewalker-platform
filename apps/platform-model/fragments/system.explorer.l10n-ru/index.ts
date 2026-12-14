// Sidecar of the explorer fragment: its Russian texts (messages.json), shipped apart from it.

import { defineSidecar } from "../../src/model/fragment.ts";
import { ID as EXPLORER } from "../system.explorer/api.ts";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: EXPLORER, locale: "ru", messages });
