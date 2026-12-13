// PROTOTYPE fragment: explorer. A subset of apps/files' Files Explorer, as a fragment of its own:
// commands only (commands.ts).

import { defineFragment } from "../../src/model/fragment.ts";
import { FileContent, ProjectFiles } from "../files/api.ts";
import { EXPLORER } from "./api.ts";
import { commands } from "./commands.ts";

export default defineFragment({
  id: EXPLORER,
  version: "1.0.0",
  title: "Explorer",
  requires: [ProjectFiles, FileContent],
  contributes: () => commands(),
});
