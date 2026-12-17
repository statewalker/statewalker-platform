// Sidecar of the l10n fragment: its Russian texts (messages.json), shipped apart from it.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as L10N } from "@statewalker/system.l10n/api";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: L10N, locale: "ru", messages });
