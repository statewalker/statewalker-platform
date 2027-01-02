// The supervised test application (tests/runtime-supervisor.test.ts, statewalker-root#982): one
// compiled-in fragment, and no other. Fragments found only in the archive store are loaded into
// the app runtime's code at run time (core.host.workerd `runtimeSupervisor`). This module is also
// the host release's catalog (`buildRuntimeRelease`): its default export.
import {
  type Application,
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  newCatalog,
  type Remote,
  withServer,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";

export const BUILTIN = "org.example.builtin";
export const Builtin = commandToken(`${BUILTIN}/ping`, {
  title: "Ping",
  access: "read",
  input: s.object({}),
  output: s.string(),
});
// keeps what it is given, to see that a full storage refuses it
const server = defineServer({
  keep: async (ctx, text: string) => {
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS kept (text TEXT)");
    ctx.storage.sql.exec("INSERT INTO kept (text) VALUES (?)", text);
    return true;
  },
});
const Server = adapterToken<Remote<typeof server>>(`${BUILTIN}/server`);
const Keep = commandToken(`${BUILTIN}/keep`, {
  title: "Keep",
  input: s.object({ size: s.number() }),
  output: s.boolean(),
});
const builtin = withServer(
  defineFragment({
    id: BUILTIN,
    title: "Built in",
    server,
    contributes: [
      command(Builtin, async () => "built in"),
      adapter<Remote<typeof server>, typeof server>(Server, (f) => f.server),
      command(Keep, async (ctx, { size }) => ctx.get(Server).keep("x".repeat(size))),
    ],
  }),
  server,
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
