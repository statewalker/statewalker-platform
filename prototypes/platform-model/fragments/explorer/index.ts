// PROTOTYPE fragment: explorer. apps/files' Files Explorer as a fragment of its own: a view
// object shared by every connection (views.ts), the commands the page and agents run
// (commands.ts), and a client half for what only a page can do, uploads and downloads (client.ts).

import { defineFragment } from "../../src/model/fragment.ts";
import { Views } from "../../src/model/runtime-api.ts";
import { FileContent, ProjectFiles } from "../files/api.ts";
import { EXPLORER, FILE_TRANSFER } from "./api.ts";
import { commands } from "./commands.ts";
import { views } from "./views.ts";

export default defineFragment({
  id: EXPLORER,
  version: "1.0.0",
  title: "Explorer",
  requires: [ProjectFiles, FileContent, Views],
  client: { source: "client.ts", components: [FILE_TRANSFER] },
  contributes: () => [...views(), ...commands()],
});
