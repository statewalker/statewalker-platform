// The archive-store test application (tests/archive-store.test.ts, statewalker-root#980): an
// application with no fragment of its own, and one fragment its host offers to install.
import {
  type Application,
  command,
  commandToken,
  defineFragment,
  newCatalog,
} from "@statewalker/core.kernel";

import { s } from "@statewalker/core.kernel/schema";
export const ID = "org.example.counted";
export const Ping = commandToken(`${ID}/ping`, {
  title: "Ping",
  access: "read",
  input: s.json<Record<string, never>>({ type: "object" }),
  output: s.json<string>({}),
});
export const counted = defineFragment({
  id: ID,
  title: "Counted",
  contributes: [command(Ping, async () => "pong", { title: "Ping" })],
});

export const storeApp: Application = {
  id: "org.example.store.app",
  version: "0.0.0",
  title: "Store",
  fragments: [],
};

export const catalog = newCatalog([storeApp], [counted]);
