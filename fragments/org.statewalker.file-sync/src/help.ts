// What the help says of file sync. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { ShowSync, SYNC_TYPE } from "./api.js";

export const syncHelp: HelpContribution = {
  groups: [{ id: "machines", title: "Work with other machines", order: 40 }],
  topics: [
    {
      id: "file-sync",
      group: "machines",
      order: 10,
      title: "Keep a folder the same on two machines",
      text: `**Sync with Another Server** shares a folder of this application with another copy of it, on another server. Both keep the files and may change them; each **Sync** brings the changes together. Where both changed the same line, a person chooses.

1. The other person opens View › Sync with Another Server and gives you the id of their device.
2. You type the folder and that id, and press **Share**. You get a link: send it.
3. They paste the link, name a new folder, and press **Join**.

It works only between servers that are linked in a private network. The person who installs the application sets that up; it can't be done from here. When the view says that this server is not linked, there are other ways: invite the person to this workspace, or give them a copy of the files with Download.`,
      keywords: ["share", "synchronize", "peer", "device", "server", "mesh", "team", "git"],
      views: [SYNC_TYPE],
      commands: [ShowSync.id],
      related: ["org.statewalker.peershare/peershare"],
    },
  ],
};
