// Sidecar of the l10n fragment: its German texts (messages.json), shipped apart from it.

import { defineSidecar } from "../../src/model/fragment.ts";
import { ID as L10N } from "../system.l10n/api.ts";
import messages from "./messages.json" with { type: "json" };

// language.svg: this language's badge, in place of the English one on View > Display Language…
export default defineSidecar({ of: L10N, locale: "de", messages, assets: ["language.svg"] });
