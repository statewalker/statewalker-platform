// The catalog the assistant app's app runtimes are created against (statewalker/statewalker-root#736):
// the application `org.statewalker.app-assistant` and its fragments with a server half (tally and
// model-proxy), with their contribution snapshots. The manifests are those of their
// `fragment.jsonc` (tests/app-runtime.cellb-node.test.ts checks it).
import { COMMANDS as MODEL_PROXY_COMMANDS } from "../fragments/model-proxy/module/index.js";
import { COMMANDS as TALLY_COMMANDS } from "../fragments/tally/module/index.js";

export const APPLICATION = "org.statewalker.app-assistant";
export const TALLY = "org.statewalker.tally";
export const MODEL_PROXY = "org.statewalker.model-proxy";

/** @type {import("@statewalker/kernel-legacy.core").RuntimeCatalog} */
export const catalog = {
  features: [
    {
      $schema: "https://statewalker.dev/schemas/feature/1.json",
      id: APPLICATION,
      version: "0.1.0",
      brand: { name: "Assistant" },
      includes: [{ fragment: TALLY }, { fragment: MODEL_PROXY }],
    },
  ],
  fragments: [
    {
      manifest: {
        $schema:
          "../../node_modules/@statewalker/kernel-legacy.core/schemas/fragment.v1.schema.json",
        id: TALLY,
        version: "0.1.0",
        name: "Tally",
        description: "A tally kept by a server half, shown as the server half's own A2UI surface.",
        engines: { platform: "^0.1.0" },
        aspects: { server: {}, client: {} },
      },
      snapshot: { commands: TALLY_COMMANDS.map((id) => ({ id })), adapters: [], extensions: [] },
    },
    {
      manifest: {
        $schema:
          "../../node_modules/@statewalker/kernel-legacy.core/schemas/fragment.v1.schema.json",
        id: MODEL_PROXY,
        version: "0.1.0",
        name: "Model proxy",
        description:
          "Calls the model provider with the key kept in your vault, so agents never see it.",
        engines: { platform: "^0.1.0" },
        aspects: { server: {}, client: {} },
      },
      snapshot: {
        commands: MODEL_PROXY_COMMANDS.map((id) => ({ id })),
        adapters: [],
        extensions: [],
      },
    },
  ],
};
