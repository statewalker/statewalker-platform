// The translation sidecar of org.statewalker.wiki: its German, French and Russian texts,
// one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as WIKI } from "@statewalker/fragment.wiki/api";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: WIKI,
  locales: { de, fr, ru },
});
