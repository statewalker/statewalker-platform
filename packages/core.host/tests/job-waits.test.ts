// A job's wait on a person in the index and in its instance's store (ADR agent-and-ui-protocols,
// decision 4; statewalker/statewalker-root#922): kept as reported, cleared by a report of none,
// gone once the job ended; and the column added to a table made before it (an upgrade).

import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { JobIndex, JobStore } from "../src/jobs.js";

function sqlOf(db = new DatabaseSync(":memory:")) {
  return {
    db,
    exec: (query: string, ...bindings: unknown[]) => {
      const rows = db.prepare(query).all(...(bindings as never[]));
      return { toArray: () => rows as Record<string, unknown>[] };
    },
  };
}

test("the index keeps a job's wait on a person until cleared, and drops it once the job ended", () => {
  const index = new JobIndex(sqlOf());
  index.record({ id: "j", fragment: "f", workflow: "w", title: "T", starter: "bob" });
  expect(index.update("j", { status: "waiting", waitsOn: "ask-user" })?.waitsOn).toBe("ask-user");
  expect(index.update("j", { logged: true })?.waitsOn).toBe("ask-user");
  expect(index.update("j", { waitsOn: null })?.waitsOn).toBeUndefined();
  index.update("j", { waitsOn: "approval" });
  expect(index.update("j", { status: "cancelled" })?.waitsOn).toBeUndefined();
});

test("an instance's store keeps the wait its run reports", () => {
  const store = new JobStore(sqlOf());
  store.open("j", { workflow: "w", title: "T", starter: "bob" });
  store.report("j", { waitsOn: "approval" });
  expect(store.read("j").waitsOn).toBe("approval");
  store.report("j", { waitsOn: "lunch" as never });
  expect(store.read("j").waitsOn).toBeUndefined();
});

test("a table made before the wait was kept gains its column", () => {
  const sql = sqlOf();
  sql.exec(
    `CREATE TABLE _jobs (id TEXT PRIMARY KEY, fragment TEXT NOT NULL,
      workflow TEXT NOT NULL, title TEXT NOT NULL, starter TEXT NOT NULL, agent TEXT,
      status TEXT NOT NULL, cancelling INTEGER NOT NULL DEFAULT 0, done REAL, total REAL,
      error TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL, ended INTEGER)`,
  );
  sql.exec(
    `CREATE TABLE _job (id TEXT PRIMARY KEY, done REAL, total REAL,
      cancelled INTEGER NOT NULL DEFAULT 0, stamp INTEGER NOT NULL DEFAULT 0, output TEXT,
      error TEXT, workflow TEXT, title TEXT, starter TEXT, agent TEXT, status TEXT)`,
  );
  const index = new JobIndex(sql);
  index.record({ id: "j", fragment: "f", workflow: "w", title: "T", starter: "bob" });
  expect(index.update("j", { waitsOn: "request" })?.waitsOn).toBe("request");
  const store = new JobStore(sql);
  store.report("j", { waitsOn: "ask-user" });
  expect(store.read("j").waitsOn).toBe("ask-user");
});

test("a job's files are kept by its instance and the index, in a store made before them too", () => {
  const sql = sqlOf();
  new JobStore(sql).read("none");
  new JobIndex(sql).all();
  sql.exec("ALTER TABLE _job DROP COLUMN resources");
  sql.exec("ALTER TABLE _jobs DROP COLUMN resources");
  const store = new JobStore(sql);
  const resources = Array.from({ length: 120 }, (_, i) => `resource://notes/${i}.md`);
  store.open("j", { workflow: "w", title: "T", starter: "bob", resources });
  const { job } = store.read("j");
  // as many as a job may name
  expect(job?.resources).toEqual(resources.slice(0, 100));
  const index = new JobIndex(sql);
  const known = { id: "j", fragment: "f", workflow: "w", title: "T", starter: "bob" };
  expect(index.record({ ...known, ...job }).resources).toHaveLength(100);
  expect(index.record({ ...known, id: "k" }).resources).toBeUndefined();
});
