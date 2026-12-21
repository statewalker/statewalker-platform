// The Standard Schema test application (statewalker/statewalker-root#1031): its two fragments
// (one mixing Valibot and `s.*`, one all Valibot), their halves paired. Host-free: run.ts runs it on a host, standard-schema.test.ts in process.

import { type Application, newCatalog, withServer } from "@statewalker/core.kernel";
import runtime from "./fragment/index.ts";
import { server } from "./fragment/server.ts";
import valibotOnly from "./valibot-only/index.ts";
import { server as valibotOnlyServer } from "./valibot-only/server.ts";

export const standardSchemaApp: Application = {
  id: "org.example.app.standard-schema",
  version: "1.0.0",
  title: "Standard Schema (tests)",
  fragments: [runtime.id, valibotOnly.id],
};

export const catalog = newCatalog(
  [standardSchemaApp],
  [
    withServer(runtime, server, { version: "1.0.0" }),
    withServer(valibotOnly, valibotOnlyServer, { version: "1.0.0" }),
  ],
);
