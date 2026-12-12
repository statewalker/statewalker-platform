// PROTOTYPE: what a Node host adds: a project stored in a directory of the machine
// (`{ backend: "node", root: "/abs/dir" }`). Imported by src/entry-node.js (CellB on Node) and by
// the in-process host (run.mjs node, the tests).
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import { registerFilesBackend } from "../files-backends.js";

registerFilesBackend("node", ({ root }) => new NodeFilesApi({ rootDir: root }));
