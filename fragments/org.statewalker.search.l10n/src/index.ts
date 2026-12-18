// The translation sidecar of org.statewalker.search (statewalker/statewalker-root#862): its
// German, French and Russian texts, one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as SEARCH } from "@statewalker/fragment.search/api";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: SEARCH,
  locales: { de, fr, ru },
});
