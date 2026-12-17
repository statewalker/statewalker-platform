// The PeerShare application's page: the platform's page (@statewalker/core.workbench.view-shadcn)
// on this build, its runtime `alice/peershare` unless the address names another (`?runtime=`,
// `?app=`). The header shows the running application's brand.
import { startPage } from "@statewalker/core.workbench.view-shadcn";
import { peershareApp } from "../application.ts";

// this module runs as build/app.js: the build is beside it
startPage({
  base: new URL(".", import.meta.url),
  runtime: "alice/peershare",
  application: peershareApp.id,
});
