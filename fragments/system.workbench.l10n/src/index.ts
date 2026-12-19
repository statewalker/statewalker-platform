// The translation sidecar of system.workbench: its German, French and Russian texts, and its
// Arabic, the platform's right-to-left fixture (statewalker/statewalker-root#911), one
// <locale>.json each, and each language's files in assets/<locale>/.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";
import ar from "./ar.json" with { type: "json" };
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: WORKBENCH,
  locales: { ar, de, fr, ru },
  assets: {
    ar: ["language.svg"],
    de: ["language.svg"],
    fr: ["language.svg"],
    ru: ["language.svg"],
  },
});
