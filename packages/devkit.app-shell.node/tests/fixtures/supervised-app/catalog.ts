// The supervised test application (tests/runtime-supervisor.test.ts, statewalker-root#982): one
// compiled-in fragment, and no other. Fragments found only in the archive store are loaded into
// the app runtime's code at run time (core.host.workerd `runtimeSupervisor`). This module is also
// the host release's catalog (`buildRuntimeRelease`): its default export.
import {
  type Application,
  command,
  commandToken,
  defineFragment,
  newCatalog,
} from "@statewalker/core.kernel";

export const BUILTIN = "org.example.builtin";
export const Builtin = commandToken<Record<string, never>, string>(`${BUILTIN}/ping`, {
  access: "read",
});
const builtin = defineFragment({
  id: BUILTIN,
  version: "1.0.0",
  title: "Built in",
  contributes: () => [command(Builtin, async () => "built in", "Ping")],
});

export const supervisedApp: Application = {
  id: "org.example.supervised.app",
  version: "0.0.0",
  title: "Supervised",
  fragments: [BUILTIN],
};

export const catalog = newCatalog([supervisedApp], [builtin]);
export default catalog;
