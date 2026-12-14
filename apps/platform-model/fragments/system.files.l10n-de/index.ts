// Sidecar of the files fragment: its German texts (messages.json), shipped apart from it.

import { defineSidecar } from "../../src/model/fragment.ts";
import { ID as FILES } from "../system.files/api.ts";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: FILES, locale: "de", messages });
