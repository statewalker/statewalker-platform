// The catalog the template app's app runtimes are created against (statewalker/statewalker-root#736):
// the application `org.statewalker.app-template` and the hello fragment, with its contribution
// snapshot. The manifest is that of `fragments/hello/fragment.jsonc` (tests/app-runtime.cellb-node.test.ts
// checks it).
import { COMMANDS as HELLO_COMMANDS } from "../fragments/hello/module/index.js";

export const APPLICATION = "org.statewalker.app-template";
export const HELLO = "org.statewalker.hello";

/** @type {import("@statewalker/kernel-legacy.core").RuntimeCatalog} */
export const catalog = {
  features: [
    {
      $schema: "https://statewalker.dev/schemas/feature/1.json",
      id: APPLICATION,
      version: "0.1.0",
      brand: { name: "Template" },
      includes: [{ fragment: HELLO }],
    },
  ],
  fragments: [
    {
      manifest: {
        $schema:
          "../../node_modules/@statewalker/kernel-legacy.core/schemas/fragment.v1.schema.json",
        id: HELLO,
        version: "0.1.0",
        name: "Hello",
        description: "Greet someone; the server half counts the greetings.",
        engines: { platform: "^0.1.0" },
        aspects: { server: {}, client: {} },
      },
      snapshot: { commands: HELLO_COMMANDS.map((id) => ({ id })), adapters: [], extensions: [] },
    },
  ],
};
