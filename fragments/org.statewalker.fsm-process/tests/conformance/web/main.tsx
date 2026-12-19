// The test application's page: the platform's page, through which the browser host's runner calls
// the runtime (`pm.call`). It opens no view: the suite runs through commands.
import { startPage } from "@statewalker/core.workbench.view-shadcn";
import { conformanceApp } from "../application.ts";

// this module runs as build/app.js: the build is beside it
startPage({
  base: new URL(".", import.meta.url),
  runtime: "alice/conformance",
  application: conformanceApp.id,
});
