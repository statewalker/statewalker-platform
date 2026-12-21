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
  withServer,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";

export const BUILTIN = "org.example.builtin";
export const Builtin = commandToken(`${BUILTIN}/ping`, {
  title: "Ping",
  access: "read",
  input: s.object({}),
  output: s.string(),
});
const builtin = withServer(
  defineFragment({
    id: BUILTIN,
    title: "Built in",
    contributes: [command(Builtin, async () => "built in")],
  }),
  undefined,
  { version: "1.0.0" },
);

export const supervisedApp: Application = {
  id: "org.example.supervised.app",
  version: "0.0.0",
  title: "Supervised",
  fragments: [BUILTIN],
};

export const catalog = newCatalog([supervisedApp], [builtin]);
export default catalog;
