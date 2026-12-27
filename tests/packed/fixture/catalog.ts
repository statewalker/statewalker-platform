// What the probe application's hosts run: system.l10n and its texts from their packages, the probe
// fragment from its folder.

import { newCatalog } from "@statewalker/core.sdk";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n/l10n";
import { probeApp } from "./application.ts";
import probe from "./fragment/src/index.ts";

export const catalog = newCatalog([probeApp], [l10n, l10nTexts, probe]);
