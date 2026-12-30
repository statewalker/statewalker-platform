// From a template to a deployment in the code studio (statewalker/statewalker-root#1179), with no tool
// outside it: a new web app is built, tested, asked and deployed as it is written, and its deployment
// goes on when the project changes; a new fragment is built, tested and run in the workspace. On
// workerd, CellB and CellB in a browser tab.

import { Subscriber } from "@statewalker/core.host/testing";
import { type HostRun, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { Build, type BuildInfo, ListProblems } from "@statewalker/fragment.build/api";
import { RunHere } from "@statewalker/fragment.build-fragment/api";
import { newFragment } from "@statewalker/fragment.build-fragment/new-fragment";
import { RunTests } from "@statewalker/fragment.build-tests/api";
import { Deploy } from "@statewalker/fragment.deploy/api";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import { askPage } from "@statewalker/fragment.preview/pages";
import { ReadLog, ID as WORKERS } from "@statewalker/fragment.workers/api";
import { webApp } from "@statewalker/fragment.workers/web-app";
import { WriteFile } from "@statewalker/system.files/api";
import { ListFragments, ShowFragments } from "@statewalker/system.fragments/api";
import { expect, test } from "vitest";
import { codeStudioApp } from "../application.ts";
import { app } from "../scripts/build.ts";

const RT = "alice/studio";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

test.each(["workerd", "cellb", "browser"] as const)(
  "on %s, a new web app and a new fragment go from their templates to where they run",
  { timeout: 240_000 },
  async (host) => {
    await runOnHost(app, host, async (run) => {
      const api = (method: string, ...args: unknown[]) =>
        run.api("runtime", RT, method, ...args) as Promise<Json>;
      const call = (command: { id: string }, args: object = {}) => api("run", command.id, args);
      const write = (uri: string, text: string) => call(WriteFile, { uri, text });
      await api("create", { id: RT, owner: "alice", application: codeStudioApp.id });
      /** Writes a project, builds it and runs its tests. */
      const made = async (at: string, files: Record<string, string>, tests: number) => {
        for (const [path, text] of Object.entries(files)) await write(`${at}/${path}`, text);
        const { builds } = (await call(Build, { project: at })) as { builds: BuildInfo[] };
        expect((await call(ListProblems, { project: at })).problems).toEqual([]);
        expect(builds.every((b) => b.state === "ok")).toBe(true);
        expect(await call(RunTests, { project: at })).toMatchObject({ passed: tests, failed: 0 });
      };

      const site = "resource://notes/guests";
      await made(site, webApp("guests"), 1);
      const sign = signer(run, call);
      expect(await sign(site, "a draft")).toEqual(["a draft"]);
      const { deployment } = await call(Deploy, { project: site });
      expect(await sign(deployment.uri, "Ada")).toEqual(["Ada"]);
      await write(`${site}/server/text.ts`, "export const clean = () => 'changed';\n");
      await call(Build, { project: site });
      expect(await sign(deployment.uri, "Bob")).toEqual(["Bob", "Ada"]);

      const list = "resource://notes/list";
      await made(list, newFragment("Shopping list"), 2);
      await call(RunHere, { project: list });
      const tab = new Subscriber("alice", await run.connect(RT));
      const { surfaceId } = await call(ShowFragments);
      const model = () => tab.model(surfaceId) as Json;
      await tab.until(() => model()?.proposed?.length);
      await tab.act(surfaceId, "accept", model().proposed[0].may[0]);
      await tab.until(() => model().plan.length || model().status);
      expect(model().status).toBe("");
      await tab.act(surfaceId, "install");
      const id = "org.example.shopping-list";
      await expect
        .poll(async () => (await call(ListFragments)).fragments, { timeout: 30_000 })
        .toContainEqual(expect.objectContaining({ id, development: true }));
      expect(await api("run", `${id}/add`, { text: " Bread " })).toMatchObject({ text: "Bread" });
      await api("run", `${id}/set-done`, { id: 1, done: true });
      const shown = (await api("run", `${id}/show`, {})).surfaceId;
      // the runtime was assembled again, with the fragment
      const later = new Subscriber("alice", await run.connect(RT));
      await later.until(() => (later.model(shown) as Json)?.items?.length);
      expect(later.model(shown)).toMatchObject({
        progress: "1 of 1 done",
        items: [{ line: "✓ Bread" }],
      });
      // so does the page that was open all the time: it connected again by itself
      await run.page?.page.getByText("1 of 1 done").first().waitFor();
    });
  },
);

/** Signs a guest book, and answers its messages: through the preview's own function, or in a tab,
 * where nothing but its page reaches the edge, in the preview. */
function signer(run: HostRun, call: (command: { id: string }, args?: object) => Promise<Json>) {
  return async (project: string, text: string): Promise<string[]> => {
    if (run.page) {
      const { page, open } = run.page;
      await open(`runtime=${RT}`);
      await call(ShowPreview, { project });
      const frame = page.locator('[data-panel^="preview-"]').frameLocator("iframe:visible");
      const field = frame.getByLabel("Your message");
      // it has read the messages before
      await expect
        .poll(async () => (await call(ReadLog, { project })).lines.length, { timeout: 30_000 })
        .toBeGreaterThan(0);
      await field.fill(text);
      await field.press("Enter");
      await frame.getByRole("listitem").filter({ hasText: text }).waitFor();
      return frame.getByRole("listitem").allInnerTexts();
    }
    const { fetch, login } = run.edge as NonNullable<HostRun["edge"]>;
    const token = await login("alice");
    const answer = await askPage(
      (to, { method, headers, body }) =>
        fetch(
          new Request(`http://local/runtimes/${RT}/fragments/${WORKERS}/${to}`, {
            method,
            headers: { ...headers, authorization: `Bearer ${token}` },
            body: body as BodyInit,
          }),
        ),
      { project, file: `${project}/server/worker.ts` },
      new Request("http://ps-x.localhost/api/messages", {
        method: "POST",
        body: new URLSearchParams({ text }),
      }),
    );
    return ((await answer.json()) as { text: string }[]).map((m) => m.text);
  };
}
