// The translation sidecar of org.statewalker.chat: its German, French and Russian texts,
// one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as CHAT } from "../api.js";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: CHAT,
  locales: { de, fr, ru },
});
