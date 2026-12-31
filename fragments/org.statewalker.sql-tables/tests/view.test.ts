// "Query with SQL" on a data file, and the view it opens: whose file it is, its changes, its texts.

import { Subscriber } from "@statewalker/core.host/testing";
import { FileActionsFor } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { OpenSql, QuerySql } from "../src/api.js";
import { CITIES, start, uri } from "./app.js";

const file = uri("data/cities.csv");

test("the files that are tables offer it, one at a time", async () => {
  const { app, write } = await start();
  const offered = async (...uris: string[]) =>
    (await app.run(FileActionsFor, { uris })).actions.some(
      (a: { command: string }) => a.command === OpenSql.id,
    );
  await write("plan.md", "# Plan");
  expect(await offered(file)).toBe(true);
  expect(await offered(uri("a.XLSX"))).toBe(true);
  expect(await offered(uri("a.parquet"))).toBe(true);
  expect(await offered(uri("a.xls"))).toBe(false);
  expect(await offered(uri("plan.md"))).toBe(false);
  expect(await offered(file, uri("a.csv"))).toBe(false);
});

test("the view names the file, and is told when it changes", async () => {
  const { app, write } = await start();
  const { surfaceId } = await app.run(OpenSql, { file });
  const tab = new Subscriber("alice", await app.connect("alice"));
  await tab.until(() => tab.model(surfaceId)?.uri);
  expect(tab.model(surfaceId)).toMatchObject({
    title: "SQL: cities.csv",
    uri: file,
    size: CITIES.length,
    labels: { "query.run": "Run" },
  });
  const { rev } = tab.model(surfaceId);
  await write("data/cities.csv", `${CITIES}Rome,Italy,1\n`);
  await tab.until(() => tab.model(surfaceId).rev !== rev);
  // the same file again: the same view
  expect((await app.run(OpenSql, { file })).surfaceId).toBe(surfaceId);
});

test("no view of what is no table, nor for a stranger", async () => {
  const { app } = await start();
  await expect(app.run(OpenSql, { file: uri("a.csv") })).rejects.toMatchObject({
    code: "not-found",
  });
  await expect(app.run(OpenSql, { file: uri("a.md") })).rejects.toMatchObject({
    code: "not-a-table",
  });
  await expect(app.runAs("mallory", OpenSql, { file })).rejects.toThrow();
});

test("a host without DuckDB says where to ask instead", async () => {
  const { app } = await start();
  await expect(app.run(QuerySql, { files: [file], sql: "select 1" })).rejects.toMatchObject({
    code: "no-engine",
    message: expect.stringContaining("Query with SQL"),
  });
});
