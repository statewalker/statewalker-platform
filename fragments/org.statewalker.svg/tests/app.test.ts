// The drawing editor in its runtime: what opens an SVG file, what its view object holds, and who
// may change it.

import "@statewalker/core.host.node/backends";
import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { EditorsFor, OpenResource, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { DRAWING_EDITOR } from "../src/api.js";
import svg from "../src/index.js";
import { EDITOR } from "../src/views.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const uri = "resource://notes/plan.svg";
const PLAN = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="2"/></svg>';

const started = async () => {
  const app = await testApplication([l10n, workbench, withServer(filesRuntime, filesServer), svg], {
    owner: "alice",
  });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  await run(WriteFile, { uri, text: PLAN });
  return { app, run };
};

test("an SVG file opens as a drawing, and as text when asked to", async () => {
  const { app, run } = await started();
  const { editors } = await run(EditorsFor, { uri });
  expect(editors[0]).toMatchObject({ id: EDITOR, default: true });
  expect(editors.map((e: Json) => e.id)).toContain("system.files/text-editor");
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(OpenResource, { uri });
  await tab.until(() => tab.model(surfaceId)?.text);
  expect(tab.model(surfaceId)).toMatchObject({ title: "plan.svg", text: PLAN });
  expect(JSON.parse(tab.model(surfaceId).options.texts)).toMatchObject({ rectangle: "Rectangle" });
  expect(tab.components(surfaceId)).toContainEqual(
    expect.objectContaining({ id: "body", component: DRAWING_EDITOR }),
  );
  // what someone else writes is shown
  const other = PLAN.replace('"4"', '"5"');
  await run(WriteFile, { uri, text: other });
  await tab.until(() => tab.model(surfaceId)?.text === other);
  expect((await run(ReadFile, { uri })).text).toBe(other);
}, 60_000);
