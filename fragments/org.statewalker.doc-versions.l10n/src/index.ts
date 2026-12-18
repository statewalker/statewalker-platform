// The translation sidecar of org.statewalker.doc-versions (statewalker/statewalker-root#863): its
// German, French and Russian texts, one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as VERSIONS } from "@statewalker/fragment.doc-versions/api";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: VERSIONS,
  locales: { de, fr, ru },
});
