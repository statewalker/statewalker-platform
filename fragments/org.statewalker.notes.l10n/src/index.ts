// The translation sidecar of org.statewalker.notes: its French texts,
// one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as NOTES } from "@statewalker/fragment.notes/api";
import fr from "./fr.json" with { type: "json" };

export default defineSidecar({
  of: NOTES,
  locales: { fr },
});
