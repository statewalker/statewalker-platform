// The translation sidecar of system.help: its German, French and Russian texts, one <locale>.json
// each.

import { defineSidecar } from "@statewalker/core.sdk";
import { ID as HELP } from "../api.js";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: HELP,
  locales: { de, fr, ru },
});
