// What the help says of features written here. English here; the other languages are the sidecar's,
// under `help.*`.

import { FRAGMENTS_TYPE } from "@statewalker/system.fragments/api";
import type { HelpContribution } from "@statewalker/system.workbench/api";
import { NewFeature, Release, RunHere } from "./api.js";

export const featureHelp: HelpContribution = {
  groups: [{ id: "features", title: "Features of your own", order: 27 }],
  topics: [
    {
      id: "fragment",
      group: "features",
      order: 10,
      title: "Add a feature to the application",
      text: `A **fragment** is a feature of the application: commands, menus and views of its own. You can write one here, with nothing to install.

- **New Feature (Fragment)…** in the File menu, under New, makes a project that works: one command in the View menu.
- **Run in This Workspace** in the Run menu builds it and asks the owner of the workspace to run it here. They agree once, in the Fragments view. Each time a file is saved, the new version replaces the one that runs.
- Errors are in Problems, with their place in the file. The last version without errors goes on running.
- **Make a Stable Version** in the Run menu keeps a version for good, once the files are committed.

A project is a fragment's when its hidden file \`.project/manifest.json\` has \`"builders": ["org.statewalker.build-fragment"]\`. A new feature has it from the start.`,
      keywords: ["fragment", "extension", "plugin", "add-on", "develop", "command", "menu"],
      views: [FRAGMENTS_TYPE],
      commands: [NewFeature.id, RunHere.id, Release.id],
    },
    {
      id: "fragment-parts",
      group: "features",
      order: 20,
      title: "A feature with views, data and tests",
      text: `A fragment can hold much more than a command: a server part that keeps data, views, and tests of all of it.

- **File › New › New Project…** makes one that works, from **Fragment of the platform**.
- \`src/api.ts\` declares what others may use of it, \`src/index.ts\` says what its commands do and draws its views, \`src/server.ts\` keeps its data.
- The editor knows the platform's types.
- Its tests run as in any project. One may start a small application with the fragment in it, with data of its own.`,
      keywords: ["server", "view", "data", "test", "template", "fragment"],
      commands: [RunHere.id],
    },
  ],
};
