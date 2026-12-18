// The code studio's page: the platform's page (@statewalker/core.workbench.view-shadcn) on this
// build, its runtime `alice/code-studio` unless the address names another (`?runtime=`, `?app=`).
// The header shows the running application's brand.
import { startPage } from "@statewalker/core.workbench.view-shadcn";
import { codeStudioApp } from "../application.ts";

// this module runs as build/app.js: the build is beside it
startPage({
  base: new URL(".", import.meta.url),
  runtime: "alice/code-studio",
  application: codeStudioApp.id,
});
