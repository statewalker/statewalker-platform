// On plain Node, which has no Worker Loader: the scripts are built and listed, and the view and the
// commands say that they do not run there.

import { Subscriber } from "@statewalker/core.host/testing";
import { askPage } from "@statewalker/fragment.preview/pages";
import { expect, test } from "vitest";
import { ID, ShowScripts } from "../src/api.js";
import { SITE, start } from "./app.js";

test("scripts are listed on plain Node, and do not run there", async () => {
  const { app, make, on } = await start({ "a.ts": "export default () => 1;\n" });
  await make();
  expect(await on.listScripts({})).toMatchObject({ host: "none", scripts: [{ file: "a.ts" }] });
  await expect(on.runScript({ file: "a.ts" })).rejects.toMatchObject({ code: "none" });
  // nor is a schedule promised that would never run
  await expect(on.setSchedule({ file: "a.ts", every: "1 hour" })).rejects.toMatchObject({
    code: "none",
  });
  expect(await on.listScripts({})).toMatchObject({ schedules: [] });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowScripts);
  await tab.until(() => tab.model(surfaceId)?.host === "none");
});

test("a page of a script answers why it can't, in words", async () => {
  const { app, make, on } = await start({
    "main.ts": "export default () => new Response('hi');\n",
  });
  await make();
  await on.setPage({ file: "main.ts" });
  const authorization = `Bearer ${await app.host.login("alice")}`;
  const answer = await askPage(
    (to, { method, headers }) =>
      app.host.fetch(
        new Request(`http://local/runtimes/${app.runtime}/fragments/${ID}/${to}`, {
          method,
          headers: { ...headers, authorization },
        }),
      ),
    { project: SITE, file: `${SITE}/main.ts` },
    new Request("http://ps-x.localhost/"),
  );
  expect(answer.status).toBe(503);
  expect(await answer.text()).toContain("Scripts do not run on this server");
});
