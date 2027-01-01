// The kitchen sink on a server (../server/README.md): `node scripts/server.ts prepare|init|start|invite|backup|restore`, over
// what `node scripts/build.ts` built (@statewalker/devkit.app.node/hosts, `serverCommand`).

import { serverCommand } from "@statewalker/devkit.app.node/hosts";
import { app } from "./build.ts";

await serverCommand(app, process.argv.slice(2));
