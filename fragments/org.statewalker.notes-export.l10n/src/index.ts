// The translation sidecar of org.statewalker.notes-export (statewalker/statewalker-root#881): its
// German, French and Russian texts, one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as NOTES_EXPORT } from "@statewalker/fragment.notes-export/api";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: NOTES_EXPORT,
  locales: { de, fr, ru },
});
