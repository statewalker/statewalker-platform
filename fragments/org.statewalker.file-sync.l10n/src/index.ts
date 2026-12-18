// The translation sidecar of org.statewalker.file-sync (statewalker/statewalker-root#861,
// statewalker-platform#371): its German, French and Russian texts, one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as FILE_SYNC } from "@statewalker/fragment.file-sync/api";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: FILE_SYNC,
  locales: { de, fr, ru },
});
