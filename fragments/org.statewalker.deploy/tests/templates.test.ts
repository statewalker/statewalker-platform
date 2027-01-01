// The templates of "New Project…" as they are (statewalker/statewalker-root#1168), inside workerd: each
// is built without a problem, answers in the preview, and is deployed.

import { testHost } from "@statewalker/core.host.node/testing";
import { ListProblems, NewProject, type Problem } from "@statewalker/fragment.build/api";
import { ID as MODULES } from "@statewalker/fragment.build-modules/api";
import { ID as NOTEBOOKS } from "@statewalker/fragment.build-notebooks/api";
import { askPage } from "@statewalker/fragment.preview/pages";
import { NOTES_TEMPLATE, ID as SCRIPTS } from "@statewalker/fragment.scripts/api";
import { ReadFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

/** Makes a project of `template`, and what its pages and its deployment's answer. */
async function made(template: string) {
  const { app, on } = await start({});
  await app.run(NewProject, { uri: "resource://w", name: "mine", template });
  // (a package that can't be fetched here is a warning)
  const { problems } = (await app.run(ListProblems, { project: "mine" })) as {
    problems: Problem[];
  };
  expect(problems.filter((p) => p.severity === "error")).toEqual([]);
  const { deployment } = await on.deploy({ project: "mine" });
  const token = await app.host.login("alice");
  const asking =
    (project: string, script = "main.ts") =>
    (path: string, method = "GET", body?: unknown) =>
      askPage(
        (to, { method, headers, body }) =>
          app.host.fetch(
            new Request(`http://local/runtimes/${app.runtime}/fragments/${SCRIPTS}/${to}`, {
              method,
              headers: { ...headers, authorization: `Bearer ${token}` },
              body: body as BodyInit,
            }),
          ),
        { project, file: `${project}/${script}` },
        new Request(`http://ps-x.localhost/${path}`, {
          method,
          ...(body !== undefined && { body: JSON.stringify(body) }),
        }),
      );
  const page = async (project: string, path: string) =>
    ((await app.run(ReadFile, { uri: `${project}/build/${path}` })) as { text: string }).text;
  return { both: ["resource://w/mine", deployment.uri], asking, page };
}

inWorkerd("the dashboard: its page, its data made by its script", async () => {
  const { both, asking, page } = await made(`${NOTEBOOKS}/dashboard`);
  for (const project of both) {
    expect(await page(project, "index.html")).toContain("Revenue by month");
    const data = await asking(project, "data/sales.json.ts")("data/sales.json");
    expect(data.status).toBe(200);
    const { sales } = (await data.json()) as { sales: object[] };
    expect(sales).toHaveLength(18);
    expect(sales[0]).toEqual({ month: "2026-01-01", product: "Tea", orders: 120, revenue: 960 });
  }
});

inWorkerd("the report: a page with its data beside it", async () => {
  const { both, page } = await made(`${NOTEBOOKS}/report`);
  for (const project of both) {
    expect(await page(project, "index.html")).toContain("A week of temperatures");
    expect(await page(project, "data/readings.csv")).toMatch(/^day,indoor,outdoor\n/);
  }
});

inWorkerd(
  "the app: its page and its styles, what is behind it, and nothing of that in the page",
  async () => {
    const { both, asking, page } = await made(`${MODULES}/app`);
    for (const project of both) {
      expect(await page(project, "index.html")).toContain("<title>mine</title>");
      expect(await page(project, "src/app.js")).toContain("https://esm.sh/react@^19.0.0");
      const css = await page(project, "src/styles.css");
      for (const rule of [".bg-primary", ".sm\\:py-16", ".hover\\:bg-muted", "light-dark("])
        expect(css).toContain(rule);
      for (const path of ["server/api.js", "AGENTS.md"])
        await expect(page(project, path)).rejects.toThrow();
      const ask = async (path: string, method?: string, body?: unknown) => {
        const answer = await asking(project, "server/api.ts")(`api/${path}`, method, body);
        return [answer.status, await answer.json()];
      };
      const tea = { id: 1, text: "tea", done: false };
      expect(await ask("tasks")).toEqual([200, []]);
      expect(await ask("tasks", "POST", { text: " tea " })).toEqual([200, tea]);
      expect(await ask("tasks/1", "PUT", { done: true })).toEqual([200, { ...tea, done: true }]);
      expect(await ask("tasks")).toEqual([200, [{ ...tea, done: true }]]);
      expect((await ask("tasks", "POST", { text: "" }))[0]).toBe(400);
      expect((await ask("tasks/9", "DELETE"))[0]).toBe(404);
      expect((await ask("others"))[0]).toBe(404);
      expect((await ask("tasks/1", "DELETE"))[0]).toBe(200);
      expect(await ask("tasks")).toEqual([200, []]);
    }
  },
);

inWorkerd("the small API: each route, on data of its own", async () => {
  const { both, asking } = await made(`${SCRIPTS}/api`);
  for (const project of both) {
    const ask = async (path: string, method?: string, body?: unknown) => {
      const answer = await asking(project)(path, method, body);
      return [answer.status, await answer.json()];
    };
    const tea = { id: 1, text: "tea", done: 0 };
    expect(await ask("")).toEqual([200, { routes: expect.arrayContaining(["GET /tasks"]) }]);
    expect(await ask("tasks")).toEqual([200, []]);
    expect(await ask("tasks", "POST", { text: " tea " })).toEqual([200, tea]);
    expect(await ask("tasks/1", "PUT", { done: true })).toEqual([200, { ...tea, done: 1 }]);
    expect(await ask("tasks/1")).toEqual([200, { ...tea, done: 1 }]);
    expect((await ask("tasks", "POST", {}))[0]).toBe(400);
    expect((await ask("tasks", "POST"))[0]).toBe(400);
    expect((await ask("tasks/9", "DELETE"))[0]).toBe(404);
    expect((await ask("tasks", "PATCH", {}))[0]).toBe(404);
    expect((await ask("tasks/1", "DELETE"))[0]).toBe(200);
    expect(await ask("tasks")).toEqual([200, []]);
  }
});

inWorkerd("the scripts: a page that keeps notes", async () => {
  const { both, asking } = await made(NOTES_TEMPLATE);
  for (const project of both) {
    const answer = await asking(project)("");
    expect(answer.headers.get("content-type")).toContain("text/html");
    expect(await answer.text()).toContain("<h1>Notes</h1>");
  }
});
