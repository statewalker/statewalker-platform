// The catalog the notes app's app runtimes are created against (statewalker/statewalker-root#735):
// the application `org.statewalker.app-notes` and the fragments it includes, with their
// contribution snapshots. The fragments' manifests are those of their `fragment.jsonc`
// (tests/app-runtime-catalog.test.ts checks it).
import { COMMANDS as NOTES_COMMANDS } from "../fragments/notes/module/index.js";

export const APPLICATION = "org.statewalker.app-notes";
export const NOTES = "org.statewalker.notes";

/** @type {import("@statewalker/kernel-legacy.core").RuntimeCatalog} */
export const catalog = {
  features: [
    {
      $schema: "https://statewalker.dev/schemas/feature/1.json",
      id: APPLICATION,
      version: "0.1.0",
      brand: { name: "Notes" },
      includes: [{ fragment: NOTES }],
    },
  ],
  fragments: [
    {
      manifest: {
        $schema:
          "../../node_modules/@statewalker/kernel-legacy.core/schemas/fragment.v1.schema.json",
        id: NOTES,
        version: "0.1.0",
        name: "Notes",
        description: "Write short notes.",
        engines: { platform: "^0.1.0" },
        aspects: { server: {}, client: {} },
      },
      snapshot: { commands: NOTES_COMMANDS.map((id) => ({ id })), adapters: [], extensions: [] },
    },
  ],
};
