// The translation sidecar of org.statewalker.git (statewalker/statewalker-root#858): its German,
// French and Russian texts, one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as GIT } from "@statewalker/fragment.git/api";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: GIT,
  locales: { de, fr, ru },
});
