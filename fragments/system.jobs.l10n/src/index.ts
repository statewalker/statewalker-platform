// The translation sidecar of system.jobs (statewalker/statewalker-root#880): its German, French and
// Russian texts, one <locale>.json each.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as JOBS } from "@statewalker/system.jobs/api";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({
  of: JOBS,
  locales: { de, fr, ru },
});
