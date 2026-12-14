// Sidecar of the image fragment: its French texts (messages.json), shipped apart from it.

import { defineSidecar } from "../../src/model/fragment.ts";
import { IMAGE } from "../image/api.ts";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: IMAGE, locale: "fr", messages });
