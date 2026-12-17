// The sandbox application on its hosts (@statewalker/devkit.app-shell.node/hosts):
//   `node scripts/run.ts browser`  its scenario in Chromium (scripts/sandbox.ts): a script in an
//                                  iframe on a random origin, behind the page's broker
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person

import { serve, serveLocalPage, withChromium } from "@statewalker/devkit.app-shell.node/hosts";
import { app } from "./build.ts";

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if (command === "browser") {
  const { sandboxChecks } = await import("./sandbox.ts");
  // its page on this process's server, its runtime in a local host; `run` runs a command of
  // alice/sandbox as alice
  await withChromium(app, (browser) =>
    sandboxChecks(browser, async (port) => {
      const { api, close } = await serveLocalPage(app, port);
      return {
        close,
        run: (command, args) => api("runtime", "alice/sandbox", "run", command, args),
      };
    }),
  );
  console.log("\nOK: the sandbox works");
} else if (command === "serve") await serve(app, kind, Number(port));
else throw new Error(`Unknown command "${command}": browser or serve`);
