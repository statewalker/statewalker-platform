// A project's script that was granted the query asks in SQL, also when a schedule runs it with nobody
// there, inside workerd (a script needs a Worker Loader). The host's alarm is rung by the test.

import { fragmentPackage, testApplication, testHost } from "@statewalker/core.host.node/testing";
import { commandsOf, instanceName, withServer } from "@statewalker/core.sdk";
import build from "@statewalker/fragment.build";
import { Build, ListProblems } from "@statewalker/fragment.build/api";
import { server as buildServer } from "@statewalker/fragment.build/server";
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
import * as scripts from "@statewalker/fragment.scripts/api";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { QuerySql } from "../src/api.js";
import { CITIES, files, sql, uri, withEngine } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");
beforeAll(async () => {
  if (testHost !== "workerd") return;
  await withEngine();
  const { default: wasmModule } = await import("esbuild-wasm/esbuild.wasm?module");
  useEsbuild(esbuildFrom({ wasmModule }));
});
afterEach(() => {
  vi.useRealTimers();
});

/** The instance that holds the project's scripts, as their fragment names it (its `projectKey`). */
async function projectKey(folder: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(folder));
  return `project-${Buffer.from(digest).toString("hex").slice(0, 32)}`;
}

const REPORT = `export default async (input, { call }) => {
  const { rows } = await call("${QuerySql.id}", {
    files: ["${uri("data/cities.csv")}"],
    sql: "select country, sum(amount) from cities group by country order by country",
  });
  return rows;
};
`;

inWorkerd("a script asks once it was granted the query, by hand and by its schedule", async () => {
  const app = await testApplication(
    [
      l10n,
      workbench,
      files,
      withServer(build, buildServer),
      await fragmentPackage(new URL("../../org.statewalker.scripts/", import.meta.url)),
      sql,
    ],
    { owner: "alice" },
  );
  const write = (path: string, text: string) => app.run(WriteFile, { uri: uri(path), text });
  await write("data/cities.csv", CITIES);
  const manifest = { name: "tools", natures: [scripts.ID] };
  await write("tools/.project/manifest.json", JSON.stringify(manifest));
  await write("tools/report.ts", REPORT);
  await app.run(Build, { project: "tools" });
  expect((await app.run(ListProblems, { project: "tools" })).problems).toEqual([]);
  const on = commandsOf(app, scripts);

  const refused = await on.runScript({ file: "report.ts" });
  expect(refused.state).toBe("failed");
  expect(refused.error?.message).toMatch(/not granted/);
  expect((await on.readGrant({})).offered.map((c) => c.id)).toContain(QuerySql.id);
  await on.setGrant({ commands: [QuerySql.id] });
  const rows = [
    ["France", null],
    ["Norway", 35],
  ];
  const ran = await on.runScript({ file: "report.ts" });
  expect(ran).toMatchObject({ state: "ok" });
  expect(JSON.parse(ran.answer ?? "")).toEqual(rows);
  expect(ran.log.map((l) => l.text)).toContain(`Ran ${QuerySql.id}`);

  // by its schedule: the file as it is then
  await on.setSchedule({ file: "report.ts", every: "15 minutes" });
  await write("data/cities.csv", `${CITIES}Rome,Italy,1\n`);
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 15 * 60_000 });
  const key = await projectKey(uri("tools"));
  const { runtime, host } = app;
  const name = instanceName(runtime, scripts.ID, key);
  const ring = [runtime, scripts.ID, "alarm", [], undefined, key];
  await host.api("fragment", name, "invoke", ...ring);
  const last = async () => (await on.listRuns({})).runs[0];
  await expect.poll(async () => (await last())?.state, { timeout: 30_000 }).toBe("ok");
  const run = await last();
  expect(run).toMatchObject({ scheduled: true });
  const { answer } = await on.readRun({ run: run?.id ?? "" });
  expect(JSON.parse(answer ?? "")).toEqual([rows[0], ["Italy", 1], rows[1]]);
});
