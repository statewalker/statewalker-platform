// The file-sync fragment (statewalker/statewalker-root#861): a project shared with a peer of an
// HTTPeers mesh and kept in sync by git. It provides the runtime's `GitMesh` (org.statewalker.git
// reaches `httpeers://` remotes through it) over the mesh the host's entry joined (`./host`), and
// serves its shares' repositories to their peers.
//
// In the fragment declaration API (ADR fragment-declaration-api): its store (./store.ts) is the
// only gateway of its commands and its view to the server part; `GitMesh` reads the server part
// as the runtime (a join's grant is the runtime's to send); its Sync view's tab is its type's, so
// it has no client half.
//
// `fileSync({ mesh })` makes the runtime half over another mesh (a test's machines, several in one
// process; paired with `./server` as the default export is); the default export uses the host's
// (`./host`'s `hostMesh`).

import { adapter, defineFragment, provide, Views } from "@statewalker/core.sdk";
import { GitMesh, type GitMeshApi, GitServer } from "@statewalker/fragment.git/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { ID, type MeshLink } from "./api.js";
import { commands } from "./commands.js";
import { syncHelp } from "./help.js";
import { hostMesh } from "./host.js";
import { gitMesh } from "./mesh.js";
import type { server } from "./server.js";
import { syncStore } from "./store.js";
import { views } from "./views.js";

export function fileSync(options: { mesh?: () => MeshLink | undefined } = {}) {
  const mesh = options.mesh ?? hostMesh;
  return defineFragment({
    id: ID,
    title: "File sync",
    requires: [L10n, ProjectFiles, Views, GitServer],
    // its server part is the `./server` entry (src/server.ts), paired by the host
    contributes: [
      syncStore(),
      adapter<GitMeshApi, typeof server>(GitMesh, (f) => gitMesh(f.asRuntime().server, mesh)),
      ...commands(mesh),
      ...views(mesh),
      provide(HelpSource, { level: "workspace", create: () => ({ help: () => syncHelp }) }),
    ],
  });
}

export default fileSync();
