// An upgrade keeps the greetings and the open Hello view (docs/guide/09-testing-and-demos.md).

import { fragmentPackage, upgradeKeeps } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { test } from "vitest";
import { CountGreetings, Greet, ShowHello } from "../src/api.js";

const hello = await fragmentPackage(new URL("..", import.meta.url));

test("an upgrade keeps the greetings, and the open view shows them", () =>
  upgradeKeeps([l10n, workbench, hello], {
    write: (app) => app.run(Greet, { name: "Ada" }),
    read: (app) => app.run(CountGreetings),
    view: { open: ShowHello, shows: (model) => model.count === "Greetings so far: 1" },
  }));
