// The tables of the runs, new and from the version that had no schedules.

import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { makeTables } from "../src/tables.js";

function database() {
  const db = new DatabaseSync(":memory:");
  const exec = (sql: string) => {
    const rows = db.prepare(sql).all() as Record<string, unknown>[];
    return { toArray: () => rows };
  };
  return { exec };
}

test("runs kept before there were schedules are still there", () => {
  const sql = database();
  sql.exec(
    "create table runs (id text primary key, file text not null, version text not null, state text not null, started integer not null, ended integer, by text, input text, answer text, error text, dropped integer not null default 0)",
  );
  sql.exec(
    "insert into runs (id, file, version, state, started) values ('a', 'a.ts', 'v', 'ok', 1)",
  );
  for (let i = 0; i < 2; i++) {
    makeTables(sql);
    expect(sql.exec("select id, scheduled, request, agent from runs").toArray()).toMatchObject([
      { id: "a", scheduled: 0, request: null, agent: null },
    ]);
  }
  const fresh = database();
  makeTables(fresh);
  expect(fresh.exec("select scheduled, request, agent from runs").toArray()).toEqual([]);
});
