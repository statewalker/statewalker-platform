// The scenario of the notebooks and what they are deployed as (statewalker/statewalker-root#1158,
// #1168) on one host: `node tests/hosts/run.ts workerd|cellb|bun|browser|cloudflare`. A dashboard made
// from its template, its data made by its script, a data source, deployed; the project changed, and
// the deployment not; the host restarted; then a small API, deployed too.

import assert from "node:assert/strict";
import { HOSTS, type Host, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { Build, ListProblems, NewProject, type Problem } from "@statewalker/fragment.build/api";
import { ID as NOTEBOOKS } from "@statewalker/fragment.build-notebooks/api";
import { Deploy, type Deployment, UseRelease } from "@statewalker/fragment.deploy/api";
import { askPage } from "@statewalker/fragment.preview/pages";
import {
  ReadBlob,
  RunScript,
  ID as SCRIPTS,
  type ScriptRunDetails,
  SetSource,
} from "@statewalker/fragment.scripts/api";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { app } from "./build.ts";
import { deployApp, RT } from "./catalog.ts";

const host = process.argv[2] as Host;
if (!HOSTS.includes(host) || host === "node") throw new Error(`Unknown host "${host}"`);
// on a server's process scripts are off until its operator turns them on
process.env.STATEWALKER_SCRIPTS = "on";

await runOnHost(app, host, async (run) => {
  const say = (text: string) => console.log(`   ${text}`);
  console.log(`\nNotebooks deployed, on ${host}`);
  await run.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: deployApp.id,
    mounts: ["w", "facts"],
  });
  const command = <T>(c: { id: string }, args: object = {}) =>
    run.api("runtime", RT, "run", c.id, args) as Promise<T>;
  const text = async (uri: string) => (await command<{ text: string }>(ReadFile, { uri })).text;
  const make = async (name: string, template: string) => {
    const { project } = await command<{ project: string }>(NewProject, {
      uri: "resource://w",
      name,
      template,
    });
    await sound(name);
    return project;
  };
  const sound = async (project: string) => {
    const { problems } = await command<{ problems: Problem[] }>(ListProblems, { project });
    const errors = problems.filter((p) => p.severity === "error");
    assert.deepEqual(errors, []);
  };
  const deploy = async (project: string) =>
    (await command<{ deployment: Deployment }>(Deploy, { project })).deployment;
  // a tab's edge is behind its page: Code studio's scenario asks its pages there
  const { edge } = run;
  const token = await edge?.login("alice");
  /** What a page of `project` is answered, by its script `file`. */
  const ask = async (project: string, file: string, path: string, init?: RequestInit) => {
    assert.ok(edge);
    const answer = await askPage(
      async (to, { method, headers, body }) =>
        edge.fetch(
          new Request(`http://local/runtimes/${RT}/fragments/${SCRIPTS}/${to}`, {
            method,
            headers: { ...headers, authorization: `Bearer ${token}` },
            body: body as BodyInit,
          }),
        ),
      { project, file: `${project}/${file}` },
      new Request(`http://page.localhost/${path}`, init),
    );
    assert.ok(answer.ok, `${path}: ${answer.status} ${await answer.clone().text()}`);
    return answer.json();
  };
  const DATA = "data/sales.json.ts";
  const made = async (project: string) => {
    if (edge) return ask(project, DATA, "data/sales.json");
    const { state, error } = await command<ScriptRunDetails>(RunScript, { project, file: DATA });
    assert.equal(state, "ok", JSON.stringify(error ?? null));
    const { base64 } = await command<{ base64: string }>(ReadBlob, {
      project,
      key: "made/data/sales.json",
    });
    return JSON.parse(Buffer.from(base64, "base64").toString());
  };
  const sales = async (project: string) => {
    const { sales } = (await made(project)) as { sales: { revenue: number }[] };
    return sales.reduce((sum, { revenue }) => sum + revenue, 0);
  };

  // ---- a dashboard: its page, and the data that its script makes
  const dashboard = await make("dashboard", `${NOTEBOOKS}/dashboard`);
  assert.match(await text(`${dashboard}/build/index.html`), /Revenue by month/);
  const total = await sales(dashboard);
  assert.ok(total > 10_000, String(total));
  say(`the dashboard is built, and its script makes its data: ${total}`);

  // ---- a data source: a folder of another storage
  await command(WriteFile, { uri: "resource://facts/rate.json", text: '{"rate":2}' });
  await command(SetSource, {
    project: dashboard,
    name: "facts",
    kind: "folder",
    address: "resource://facts",
  });
  const script = await text(`${dashboard}/data/sales.json.ts`);
  const withRate = (more: string) =>
    script.replace("{ files }", "{ files, sources }").replace(
      "  return { made",
      `  const { rate } = await (await sources.facts.read("rate.json"))!.json();
  for (const line of sales) line.revenue *= rate${more};
  return { made`,
    );
  const save = async (code: string) => {
    await command(WriteFile, { uri: `${dashboard}/data/sales.json.ts`, text: code });
    await command(Build, { project: dashboard });
    await sound(dashboard);
  };
  await save(withRate(""));
  assert.equal(await sales(dashboard), total * 2);
  say("its script reads a data source");

  // ---- deployed: with the sources of its own, and data of its own
  const live = await deploy(dashboard);
  await command(SetSource, {
    project: live.uri,
    name: "facts",
    kind: "folder",
    address: "resource://facts",
  });
  assert.equal(await sales(live.uri), total * 2);
  assert.match(await text(`${live.uri}/build/index.html`), /Revenue by month/);
  await save(withRate(" * 10"));
  const page = await text(`${dashboard}/index.md`);
  await command(WriteFile, {
    uri: `${dashboard}/index.md`,
    text: page.replace("Revenue by month", "Money by month"),
  });
  await command(Build, { project: dashboard });
  assert.equal(await sales(dashboard), total * 20);
  assert.match(await text(`${dashboard}/build/index.html`), /Money by month/);
  assert.equal(await sales(live.uri), total * 2);
  assert.match(await text(`${live.uri}/build/index.html`), /Revenue by month/);
  say("deployed: the project changed, and the deployment did not");

  await run.restart();
  assert.equal(await sales(live.uri), total * 2);
  const { deployment: again } = await command<{ deployment: Deployment }>(Deploy, {
    project: dashboard,
  });
  assert.equal(again.release, "2");
  assert.equal(await sales(live.uri), total * 20);
  await command(UseRelease, { deployment: live.name, release: "1" });
  assert.match(await text(`${live.uri}/build/index.html`), /Revenue by month/);
  assert.equal(await sales(live.uri), total * 2);
  say("after a restart: a second release, and back to the first");

  // ---- the small API: the project's data and the deployment's are apart
  const api = await make("tasks", `${SCRIPTS}/api`);
  const its = await deploy(api);
  const task = (project: string, body: object) =>
    ask(project, "main.ts", "tasks", { method: "POST", body: JSON.stringify(body) });
  if (edge) {
    assert.deepEqual(await task(api, { text: "tea" }), { id: 1, text: "tea", done: 0 });
    assert.deepEqual(await ask(its.uri, "main.ts", "tasks"), []);
    assert.deepEqual(await task(its.uri, { text: "milk" }), { id: 1, text: "milk", done: 0 });
    assert.deepEqual(await ask(api, "main.ts", "tasks"), [{ id: 1, text: "tea", done: 0 }]);
    say("the small API answers, in the project and deployed, each with its own table");
  }

  // ---- the report has no script, and is deployed all the same
  const report = await make("report", `${NOTEBOOKS}/report`);
  const shown = await deploy(report);
  assert.match(await text(`${shown.uri}/build/index.html`), /A week of temperatures/);
  assert.match(await text(`${shown.uri}/build/data/readings.csv`), /^day,indoor,outdoor/);
  say("the report is deployed");
});
console.log("\nOK");
process.exit(0);
