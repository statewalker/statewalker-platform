// The translation sidecar of org.statewalker.build-modules (statewalker/statewalker-root#859): its German,
// French and Russian texts, one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as MODULES } from "@statewalker/fragment.build-modules/api";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: MODULES,
  locales: { de, fr, ru },
});
