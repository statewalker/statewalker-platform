// PROTOTYPE: what a Node host adds: a project stored in a directory of the machine
// (`{ backend: "node", root: "/abs/dir" }`). Imported by entry-node.ts (CellB on Node) and by the
// in-process host (apps/platform-model scripts/run.ts node, the tests).

import { registerFilesBackend } from "@statewalker/core.runtime-storage";
import { NodeFilesApi } from "@statewalker/webrun-files-node";

registerFilesBackend("node", ({ root }) => {
  if (!root) throw new Error('The "node" backend needs a root directory');
  return new NodeFilesApi({ rootDir: root });
});
