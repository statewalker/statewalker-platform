// The Assistant application on its hosts (@statewalker/devkit.app-shell.node/hosts):
// `node scripts/run.ts serve [node|cellb|browser] [port]` serves its page for a person.

import { serve } from "@statewalker/devkit.app-shell.node/hosts";
import { app } from "./build.ts";

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if (command !== "serve") throw new Error(`Unknown command "${command}": serve`);
await serve(app, kind, Number(port));
