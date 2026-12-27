import { startPage } from "@statewalker/core.shell.browser";

startPage({
  base: new URL(".", import.meta.url),
  runtime: "alice/page",
  application: "org.example.page.app",
});
