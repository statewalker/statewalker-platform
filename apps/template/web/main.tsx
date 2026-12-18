// The template's page: the platform's page (@statewalker/core.workbench.view-shadcn) on this build,
// its runtime `alice/template` unless the address names another (`?runtime=`); the Hello view
// opens by the application's layout (application.ts).
import { startPage } from "@statewalker/core.workbench.view-shadcn";
import { templateApp } from "../application.ts";

// this module runs as build/app.js: the build is beside it
startPage({
  base: new URL(".", import.meta.url),
  runtime: "alice/template",
  application: templateApp.id,
});
