// The translation sidecar of system.explorer: its German, French and Russian texts,
// one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as EXPLORER } from "@statewalker/system.explorer/api";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: EXPLORER,
  locales: { de, fr, ru },
});
