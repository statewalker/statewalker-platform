// The measured application (statewalker/statewalker-root#984): no fragment is compiled in; its
// runtimes install theirs from the archive store. Also the host release's catalog
// (`buildRuntimeRelease`): its default export.
import { type Application, newCatalog } from "@statewalker/core.kernel";

export const measuredApp: Application = {
  id: "org.example.measured.app",
  version: "0.0.0",
  title: "Measured",
  fragments: [],
};

export const catalog = newCatalog([measuredApp], []);
export default catalog;
