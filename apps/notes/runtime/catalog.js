// The catalog the notes app's app runtimes are created against (statewalker/statewalker-root#735,
// #736): the application `org.statewalker.app-notes` and the fragments an app runtime can hold, with
// their contribution snapshots. The application includes the notes fragment; notes-export,
// system.tasks and lunora-todos are added by an app runtime's overlay. The fragments' manifests are those of their
// `fragment.jsonc` (tests/app-runtime-catalog.test.ts checks it).
import { COMMANDS as TASKS_COMMANDS } from "@statewalker/system.tasks/module";
import { COMMANDS as LUNORA_COMMANDS } from "../fragments/lunora-todos/module/index.js";
import { COMMANDS as NOTES_COMMANDS } from "../fragments/notes/module/index.js";
import { COMMANDS as NOTES_EXPORT_COMMANDS } from "../fragments/notes-export/module/index.js";

export const APPLICATION = "org.statewalker.app-notes";
export const NOTES = "org.statewalker.notes";
export const NOTES_EXPORT = "org.statewalker.notes-export";
export const TASKS = "system.tasks";
export const LUNORA = "org.statewalker.lunora-todos";

const snapshot = (commands) => ({
  commands: commands.map((id) => ({ id })),
  adapters: [],
  extensions: [],
});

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
      snapshot: snapshot(NOTES_COMMANDS),
    },
    {
      manifest: {
        $schema:
          "../../node_modules/@statewalker/kernel-legacy.core/schemas/fragment.v1.schema.json",
        id: NOTES_EXPORT,
        version: "0.1.0",
        name: "Notes export",
        description: "Export the notes, and keep every export.",
        engines: { platform: "^0.1.0" },
        requires: { [NOTES]: "^0.1.0" },
        aspects: { server: {}, client: {} },
      },
      snapshot: snapshot(NOTES_EXPORT_COMMANDS),
    },
    {
      manifest: {
        $schema: "./node_modules/@statewalker/kernel-legacy.core/schemas/fragment.v1.schema.json",
        id: TASKS,
        version: "0.1.0",
        name: "Tasks",
        description:
          "The host's task queue: commands exposed as `task` served from it, and publishing, cancelling and job logs.",
        engines: { platform: "*" },
        aspects: { server: {}, client: {} },
      },
      snapshot: snapshot(TASKS_COMMANDS),
    },
    {
      manifest: {
        $schema:
          "../../node_modules/@statewalker/kernel-legacy.core/schemas/fragment.v1.schema.json",
        id: LUNORA,
        version: "0.1.0",
        name: "Lunora todos",
        description: "Lunora's todo-app, its backend run as this fragment's server half.",
        engines: { platform: "^0.1.0" },
        aspects: { server: {}, client: {} },
      },
      snapshot: snapshot(LUNORA_COMMANDS),
    },
  ],
};
