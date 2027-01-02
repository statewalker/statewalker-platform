// What the help says of deployments. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { DEPLOYMENTS_TYPE, Deploy, ExportDeployment, SetVisitors, ShowDeployments } from "./api.js";

export const deployHelp: HelpContribution = {
  groups: [{ id: "deployments", title: "Deployments", order: 26 }],
  topics: [
    {
      id: "deploy",
      group: "deployments",
      order: 10,
      title: "Deploy a project",
      text: `**Deploy Project** in the Run menu makes a **release** of the project you work in: its pages and its scripts as they are now. The release runs apart from the project, so your next edits change nothing there.

- A deployment has its own data, variables, secrets and schedules. Set them in its scripts, opened from the **Deployments** view. Its schedules start paused.
- A web app's Worker comes along, with Durable Objects, variables and secrets of its own. The **Deployments** view names those of the project that are not set there, and **Set a variable…** sets them.
- Deploy again for a new release: the data stays.
- **Use release** goes back to an earlier release, on the same data.
- **Remove** stops it and erases what it kept, for good. The project stays.

The members of this workspace open it, and at first nobody else. **Visitors…** gives it a public address of its own, where people with no account open it: everyone, or whoever has its secret link.`,
      keywords: ["publish", "release", "production", "version", "rollback", "dashboard", "app"],
      views: [DEPLOYMENTS_TYPE],
      commands: [Deploy.id, SetVisitors.id, ShowDeployments.id],
    },
    {
      id: "export",
      group: "deployments",
      order: 20,
      title: "Run it elsewhere",
      text: `**Export…** in the Deployments view writes the release in use to a folder that runs without this application: with \`wrangler\` on Cloudflare, or with CellB on a server of yours. Its README says how.

- The folder has the pages, the scripts and, if you ask for it, the data they keep.
- Secrets are never in it: the README names those to set.`,
      keywords: ["cloudflare", "wrangler", "cellb", "server", "host", "folder", "worker"],
      views: [DEPLOYMENTS_TYPE],
      commands: [ExportDeployment.id],
    },
  ],
};
