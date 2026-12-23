// The EmDash spike's test page: the platform's page (the workbench), its layout opening the
// EmDash view.
import { startPage } from "@statewalker/core.shell.browser";
import { emdashTestApp } from "../application.ts";

// this module runs as build/app.js: the build is beside it
startPage({
  base: new URL(".", import.meta.url),
  runtime: "alice/site",
  application: emdashTestApp.id,
});
