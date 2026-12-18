// The translation sidecar of org.statewalker.typescript (statewalker/statewalker-root#860): its
// German, French and Russian texts, one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as TYPESCRIPT } from "@statewalker/fragment.typescript/api";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: TYPESCRIPT,
  locales: { de, fr, ru },
});
