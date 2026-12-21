// The archive-store test application (tests/archive-store.test.ts, statewalker-root#980): an
// application with no fragment of its own, and one fragment its host offers to install.
import {
  type Application,
  command,
  commandToken,
  defineFragment,
  newCatalog,
} from "@statewalker/core.kernel";

export const ID = "org.example.counted";
export const Ping = commandToken<Record<string, never>, string>(`${ID}/ping`, { access: "read" });
export const counted = defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Counted",
  contributes: () => [command(Ping, async () => "pong", "Ping")],
});

export const storeApp: Application = {
  id: "org.example.store.app",
  version: "0.0.0",
  title: "Store",
  fragments: [],
};

export const catalog = newCatalog([storeApp], [counted]);
