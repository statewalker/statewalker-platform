// Sidecar of the l10n fragment: its Russian texts (messages.json), shipped apart from it.

import { defineSidecar } from "../../src/model/fragment.ts";
import { L10N } from "../l10n/api.ts";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: L10N, locale: "ru", messages });
