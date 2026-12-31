// The translation sidecar of org.statewalker.assistant: its German, French and Russian texts,
// one <locale>.json each.

import { defineSidecar } from "@statewalker/core.sdk";
import { ID as ASSISTANT } from "../api.js";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: ASSISTANT,
  locales: { de, fr, ru },
});
