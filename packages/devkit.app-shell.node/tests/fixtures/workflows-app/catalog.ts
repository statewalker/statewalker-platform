// The run-time Workflows test application (tests/run-time-workflows.test.ts,
// statewalker/statewalker-root#983): no fragment is compiled in. Also the host release's catalog
// (`buildRuntimeRelease`): its default export.
import { type Application, newCatalog } from "@statewalker/core.kernel";

export const workflowsApp: Application = {
  id: "org.example.workflows.app",
  version: "0.0.0",
  title: "Workflows",
  fragments: [],
};

export const catalog = newCatalog([workflowsApp], []);
export default catalog;
