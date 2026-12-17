// The translation sidecar of org.statewalker.fsm-process: its German, French and Russian texts,
// one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as FSM_PROCESS } from "@statewalker/fragment.fsm-process/api";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: FSM_PROCESS,
  locales: { de, fr, ru },
});
