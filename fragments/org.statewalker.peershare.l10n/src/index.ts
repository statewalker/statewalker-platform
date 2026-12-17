// The translation sidecar of org.statewalker.peershare: its German, French and Russian texts,
// one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as PEERSHARE } from "@statewalker/fragment.peershare/api";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: PEERSHARE,
  locales: { de, fr, ru },
});
