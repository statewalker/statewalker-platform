// The PeerShare application on its hosts (@statewalker/devkit.app-shell.node/hosts):
//   `node scripts/run.ts browser`  its scenario in Chromium (scripts/peershare.ts): two members,
//                                  a relay, a local proxy, a Service in a session origin of its own
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person

import { serve, serveLocalPage, withChromium } from "@statewalker/devkit.app-shell.node/hosts";
import { app, root } from "./build.ts";

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if (command === "browser") {
  const { peershareChecks } = await import("./peershare.ts");
  await withChromium(app, (browser) =>
    peershareChecks(browser, `${root}data`, (port) => serveLocalPage(app, port)),
  );
  console.log("\nOK: PeerShare works");
} else if (command === "serve") await serve(app, kind, Number(port));
else throw new Error(`Unknown command "${command}": browser or serve`);
