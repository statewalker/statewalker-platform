// The Matrix launcher's test page: the platform's page (the workbench), its layout opening the
// Matrix view.
import { startPage } from "@statewalker/core.workbench.view-shadcn";
import { matrixTestApp } from "../application.ts";

// this module runs as build/app.js: the build is beside it
startPage({
  base: new URL(".", import.meta.url),
  runtime: "alice/matrix",
  application: matrixTestApp.id,
});
