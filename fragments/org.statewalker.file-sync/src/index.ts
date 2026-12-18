// The file-sync fragment (statewalker/statewalker-root#861): a project shared with a peer of an
// HTTPeers mesh and kept in sync by git. It provides the runtime's `GitMesh` (org.statewalker.git
// reaches `httpeers://` remotes through it) over the mesh the host's entry joined (`./host`), and
// serves its shares' repositories to their peers.
//
// `fileSync({ mesh })` makes the fragment over another mesh (a test's machines, several in one
// process); the default export uses the host's (`./host`'s `hostMesh`).

import { defineFragment, provide, Views } from "@statewalker/core.kernel";
import { GitMesh } from "@statewalker/fragment.git/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, type MeshLink } from "./api.js";
import { commands, menus } from "./commands.js";
import { hostMesh } from "./host.js";
import { gitMesh } from "./mesh.js";
import { server } from "./server.js";
import { views } from "./views.js";

export function fileSync(options: { mesh?: () => MeshLink | undefined } = {}) {
  const mesh = options.mesh ?? hostMesh;
  return defineFragment({
    id: ID,
    version: "1.0.0",
    title: "File sync",
    requires: [L10n, ProjectFiles, Views],
    server,
    // its view's tab in the platform's page (src/client.ts)
    client: { source: "client.ts", components: [] },
    contributes: (f) => [
      provide(GitMesh, { level: "workspace", create: () => gitMesh(f, mesh) }),
      ...commands(f, mesh),
      ...menus(),
      ...views(f, mesh),
    ],
  });
}

export default fileSync();
