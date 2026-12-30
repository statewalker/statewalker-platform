// On plain Node, which has no Worker Loader: the scripts are built and listed, and the view and the
// commands say that they do not run there.

import { Subscriber } from "@statewalker/core.host/testing";
import { expect, test } from "vitest";
import { ShowScripts } from "../src/api.js";
import { start } from "./app.js";

test("scripts are listed on plain Node, and do not run there", async () => {
  const { app, make, on } = await start({ "a.ts": "export default () => 1;\n" });
  await make();
  expect(await on.listScripts({})).toMatchObject({ host: "none", scripts: [{ file: "a.ts" }] });
  await expect(on.runScript({ file: "a.ts" })).rejects.toMatchObject({ code: "none" });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowScripts);
  await tab.until(() => tab.model(surfaceId)?.host === "none");
});
