// The translation sidecar of org.statewalker.notes: its German, French and
// Russian texts, one <locale>.json each.

import { defineSidecar } from "@statewalker/core.sdk";
import { ID as NOTES } from "../api.js";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: NOTES,
  locales: { de, fr, ru },
});
