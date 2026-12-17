// The translation sidecar of system.l10n: its German, French and Russian texts,
// one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as L10N } from "@statewalker/system.l10n/api";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: L10N,
  locales: { de, fr, ru },
});
