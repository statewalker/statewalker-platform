// Sidecar of the image fragment: its Russian texts (messages.json), shipped apart from it.

import { defineSidecar } from "../../src/model/fragment.ts";
import { ID as IMAGE } from "../org.statewalker.image/api.ts";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: IMAGE, locale: "ru", messages });
