// The search fragment's server half in a browser page (tests/browser.test.ts bundles it): the
// fragment instance (core.host's FragmentCell, as CellB's browser host runs it) over a
// Durable Object's storage on sqlite-wasm, the SQLite every browser host's instance keeps. An
// index is filled, searched for a caller (the runtime's `access/check` answered here: a member
// who may not see `secret/`), and found again by a new instance over the same storage, as after
// the runtime's sleep. Answers what it found.

import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { FragmentCell } from "@statewalker/core.host";
import { newCatalog, type SqlStorage, withServer } from "@statewalker/core.sdk";
import type { IndexedBlock } from "../../src/blocks.js";
import runtime from "../../src/index.js";
import { server } from "../../src/server.js";

// its runtime half paired with its server part, built apart
const search = withServer(runtime, server);

const RT = "alice/search";

/** A Durable Object's `ctx.storage` over one sqlite-wasm database. */
function doStorage(db: {
  exec(o: {
    sql: string;
    bind?: unknown[];
    rowMode: "object";
    returnValue: "resultRows";
  }): Record<string, unknown>[];
}): SqlStorage {
  return {
    sql: {
      exec: (sql, ...bind) => {
        const rows = db.exec({
          sql,
          ...(bind.length ? { bind } : {}),
          rowMode: "object",
          returnValue: "resultRows",
        });
        return { toArray: () => rows };
      },
    },
    transaction: async (closure) => {
      db.exec({ sql: "SAVEPOINT tx", rowMode: "object", returnValue: "resultRows" });
      try {
        const out = await closure();
        db.exec({ sql: "RELEASE tx", rowMode: "object", returnValue: "resultRows" });
        return out;
      } catch (e) {
        db.exec({ sql: "ROLLBACK TO tx", rowMode: "object", returnValue: "resultRows" });
        db.exec({ sql: "RELEASE tx", rowMode: "object", returnValue: "resultRows" });
        throw e;
      }
    },
  };
}

/** The runtime's `access/check` for bob: everything under `secret/` is hidden. */
const runtimes = {
  getByName: () => ({
    call: async (_method: string, [envelope, uris]: [{ principal?: string }, string[]]) =>
      Object.fromEntries(
        uris.map((u) => [
          u,
          envelope.principal === "bob" && u.includes("/secret/") ? "hidden" : "read",
        ]),
      ),
  }),
};

/** What the chain's steps put of a file whose sections are `texts`, by title. */
const file = (path: string, texts: Record<string, string>) => ({
  file: {
    path,
    hash: path,
    sections: Object.keys(texts).map((title, i) => ({
      key: title.toLowerCase().replace(" ", "-"),
      title,
      startLine: i * 3 + 1,
      endLine: i * 3 + 2,
    })),
  },
  blocks: Object.entries(texts).map(
    ([title, text], i): IndexedBlock => [`${i}.0`, `${title}\n${text}`],
  ),
});

async function run() {
  const sqlite3 = await sqlite3InitModule();
  const db = new sqlite3.oo1.DB(":memory:", "c");
  const storage = doStorage(db as never);
  const catalog = newCatalog([], [search]);
  const cell = () => new FragmentCell(storage as never, catalog, runtimes as never);
  const instance = cell();
  const call = (method: string, args: unknown[], principal?: string) =>
    instance.invoke(RT, search.id, method, args, {
      appRuntime: RT,
      ...(principal ? { principal } : {}),
    });
  const ways = { meaning: false, parts: true };
  const project = "resource://notes";
  await call("follow", [[{ project, on: true, parts: true }]]);
  for (const { file: f, blocks } of [
    file("guide/setup.md", {
      Install: "Run it.",
      "Vector index": "The vector index persists embeddings.",
    }),
    file("secret/plan.md", { Plan: "The vector plan." }),
  ]) {
    const rev = await call("put", [project, f, blocks, 0]);
    await call("cut", [project, f.path, rev, blocks, 0]);
  }
  const scopes = [{ project: "resource://notes", prefix: "" }];
  const alice = await call("search", [scopes, "vector", { limit: 10, ways }], "alice");
  const bob = await call("search", [scopes, "vector", { limit: 10, ways }], "bob");
  const parts = await call("search", [scopes, "ecto", { limit: 10, ways }], "bob");
  // a new instance over the same storage (the runtime slept): the index is there
  const again = await cell().invoke(
    RT,
    search.id,
    "search",
    [scopes, "embeddings", { limit: 10, ways }],
    {
      appRuntime: RT,
    },
  );
  const tables = storage.sql
    .exec("SELECT name FROM sqlite_master WHERE type = 'table'")
    .toArray()
    .map((r) => String(r.name));
  return { alice, bob, parts, again, tables };
}

(globalThis as { searchResult?: Promise<unknown> }).searchResult = run().catch((e) => ({
  error: String(e?.stack ?? e),
}));
