// A release where there are neither builders, editors nor git: taken there with a runtime's export.

import { testHost } from "@statewalker/core.host.node/testing";
import * as scriptsApi from "@statewalker/fragment.scripts/api";
import { expect, test } from "vitest";
import { ID } from "../src/api.js";
import { LIVE, SITE, start, startAlone } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

inWorkerd("an exported deployment runs in an application without builders or git", async () => {
  const { app, on, scripts } = await start({
    "main.ts": `export default async (_, { sql }) => {
  await sql("create table if not exists runs (id integer primary key)");
  await sql("insert into runs default values");
  return (await sql("select count(*) as n from runs"))[0].n;
};
`,
    "index.md": "# One",
  });
  await on.deploy({});
  await scripts.setSchedule({ project: SITE, file: "main.ts", every: "1 hour" });
  await on.deploy({});
  await scripts.setSchedule({ project: LIVE, file: "main.ts", on: false });
  await scripts.runScript({ project: LIVE, file: "main.ts" });
  const bundle = JSON.parse(JSON.stringify(await app.call("exportRuntime", { data: true })));
  const alone = await startAlone();
  const id = `${alone.runtime}-moved`;
  bundle.application = { id: alone.application.id, version: alone.application.version };
  await alone.host.api("runtime", id, "importRuntime", { id, owner: "alice", bundle });
  const token = await alone.host.login("alice");
  const there = async (command: string, input: object = {}) => {
    const answer = await alone.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: id, args: [command, input] }),
      }),
    );
    const { value, error } = (await answer.json()) as {
      value: Record<string, unknown>;
      error?: { message: string };
    };
    if (error) throw new Error(error.message);
    return value;
  };
  expect(await there(`${ID}/list`)).toMatchObject({
    deployments: [{ uri: LIVE, release: "2", releases: [{ id: "2" }] }],
  });
  expect(await there("system.files/read", { uri: `${LIVE}/build/index.html` })).toMatchObject({
    text: expect.stringMatching(/>One</),
  });
  await expect
    .poll(async () => (await there(`${scriptsApi.ID}/list`, { project: LIVE })).version)
    .toBeTruthy();
  // paused before the export: nothing turns it on
  expect(await there(`${scriptsApi.ID}/list`, { project: LIVE })).toMatchObject({
    schedules: [{ file: "main.ts", on: false }],
  });
  expect(await there(`${scriptsApi.ID}/run`, { project: LIVE, file: "main.ts" })).toMatchObject({
    state: "ok",
    answer: "2",
  });
});
