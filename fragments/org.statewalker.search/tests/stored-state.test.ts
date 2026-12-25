// Its stored state (statewalker/statewalker-root#1027): what an instance stored in the form before
// the chain's steps filled its indexes is read by nobody, and gone with the first file put.

import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { serverInstance } from "@statewalker/core.host/testing";
import type { SqlStorage } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

/** An instance's own SQLite storage, in memory. */
function storage(): SqlStorage {
  const db = new DatabaseSync(":memory:");
  const exec = (sql: string, ...bind: unknown[]) => {
    const rows = db.prepare(sql).all(...(bind as SQLInputValue[]));
    return { toArray: () => rows };
  };
  return {
    sql: { exec: exec as SqlStorage["sql"]["exec"] },
    transaction: async (closure) => {
      db.exec("SAVEPOINT tx");
      try {
        const out = await closure();
        db.exec("RELEASE tx");
        return out;
      } catch (e) {
        db.exec("ROLLBACK TO tx");
        db.exec("RELEASE tx");
        throw e;
      }
    },
  };
}

const project = "resource://notes";
const ways = { meaning: false, parts: false };

test("an index of the form before is made anew", async () => {
  const doc = { path: "old.md", hash: "h1", blocks: [{ key: "k", title: "Old", text: "Old" }] };
  const one = serverInstance(server, {
    [`doc/${encodeURIComponent(project)}/old.md`]: doc,
    [`pending/${encodeURIComponent(project)}/old.md`]: "h1",
    [`index/${project}`]: "i1",
    "index/next": 1,
    [`scanned/${project}`]: 7,
  });
  Object.assign(one.ctx, { storage: storage() });
  const scopes = [{ project, prefix: "" }];
  expect(await one.call("status", scopes, ways)).toMatchObject([{ documents: 0, indexed: 7 }]);
  const file = { path: "new.md", hash: "h2", sections: [{ key: "new", title: "New" }] };
  const rev = await one.call("put", project, file, [["0.0", "New\ntext"]]);
  expect(await one.call("status", scopes, ways)).toEqual([{ project, documents: 1, blocks: 1 }]);
  expect(await one.call("search", scopes, "text old", { limit: 5, ways })).toMatchObject([
    { path: "new.md", key: "new", piece: 0, by: ["words"] },
  ]);
  const keys = Object.keys(one.stored());
  expect(keys.filter((k) => /^(doc|pending|scanned)\//.test(k))).toEqual([]);
  // the same file again is the same; another one has another number, and is first out of the rest
  expect(await one.call("put", project, file, [])).toBe(rev);
  await one.call("cut", project, "new.md", rev, [["0.0", "New\ntext"]]);
  const next = await one.call("put", project, { ...file, hash: "h3" }, [["0.0", "New\nwords"]]);
  expect(next).toBeGreaterThan(rev as number);
  const parts = { limit: 5, ways: { ...ways, parts: true } };
  expect(await one.call("search", scopes, "ext", parts)).toEqual([]);
  // a step that comes late, with the file as it was, adds nothing
  await one.call("cut", project, "new.md", rev, [["0.0", "New\ntext"]]);
  expect(await one.call("search", scopes, "ext", parts)).toEqual([]);
});
