// The explorer's commands: what the page and agents run by name. Each one works through
// adapters and publishes view objects; none returns UI. The explorer's own buttons are actions
// of its view object (views.ts), which run these commands where one exists.

import { Editor } from "../../src/a2ui/views.ts";
import { command } from "../../src/model/fragment.ts";
import { Views } from "../../src/model/runtime-api.ts";
import { FileContent } from "../files/api.ts";
import { EXPLORER_VIEW, Mount, NewNote, OpenResource, ShowExplorer } from "./api.ts";
import { EXPLORER_TYPE } from "./views.ts";

export const commands = () => [
  command(
    ShowExplorer,
    async ({ workspace }) => ({
      surfaceId: await workspace
        .require(Views)
        .open({ id: EXPLORER_VIEW, type: EXPLORER_TYPE, params: {} }),
    }),
    "Show the explorer",
  ),

  command(
    OpenResource,
    async ({ workspace }, { uri }) => ({
      surfaceId: await workspace
        .require(Views)
        .open(await workspace.resource(uri).view(Editor).open()),
    }),
    "Open",
  ),

  command(
    NewNote,
    async ({ workspace, runtime }, { uri }) => {
      const resource = workspace.resource(uri);
      const content = resource.require(FileContent);
      if (!(await content.exists()))
        await content.write(`# ${resource.path.split("/").pop()?.replace(/\.md$/, "")}\n\n`);
      return runtime.run(OpenResource, { uri });
    },
    "New note",
  ),

  command(
    Mount,
    async ({ workspace, runtime }, { name, backend, root, handle }) => {
      if (!name) throw new Error("Mount: a project name, please");
      runtime.addProject({
        name,
        files: { backend, ...(root ? { root } : {}), ...(handle ? { handle } : {}) },
      });
      await workspace.require(Views).reload(EXPLORER_VIEW);
      return { projects: workspace.projects().map((p) => p.name) };
    },
    "Mount a project",
  ),
];
