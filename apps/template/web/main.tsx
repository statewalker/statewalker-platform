// The template's page: the platform's page (@statewalker/core.workbench.view-shadcn) on this build,
// its runtime `alice/template` unless the address names another (`?runtime=`), the Hello view open
// once it runs.
import { startPage } from "@statewalker/core.workbench.view-shadcn";
import { ShowHello } from "@statewalker/fragment.hello/api";
import { templateApp } from "../application.ts";

// this module runs as build/app.js: the build is beside it
startPage({
  base: new URL(".", import.meta.url),
  runtime: "alice/template",
  application: templateApp.id,
  brand: "Template",
  async afterStart({ run }) {
    await run(ShowHello, {});
  },
});
