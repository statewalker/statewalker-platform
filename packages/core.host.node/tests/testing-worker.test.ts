// The test application without Node (src/testing-worker.ts), over SQLite as WebAssembly: what a
// fragment stores is there after a sleep, and after an upgrade.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { adapter, command, defineFragment, defineServer, forward } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import { beforeAll, expect, test } from "vitest";
import { packageOf, testApplication, upgradeKeeps, useSqlite } from "../src/testing-worker.js";

const ID = "org.example.counter";
const own = declare(ID);
const Counter = own.adapter<{ add(by: number): Promise<number> }>("counter");
const Add = own.command("add", {
  title: "Add",
  access: "write",
  input: { by: s.integer() },
  output: s.integer(),
});
const counter = packageOf({
  pkg: { version: "1.2.3" },
  load: async (entry) =>
    entry === "."
      ? {
          default: defineFragment({
            id: ID,
            contributes: [
              adapter(Counter, forward("add")),
              command(Add, (ctx, { by }) => ctx.get(Counter).add(by)),
            ],
          }),
        }
      : {
          server: defineServer({
            add({ storage }, by: number) {
              storage.sql.exec("create table if not exists n (v integer)");
              storage.sql.exec("insert into n values (?)", by);
              return Number(storage.sql.exec("select sum(v) as v from n").toArray()[0]?.v);
            },
          }),
        },
});

beforeAll(async () => {
  const file = createRequire(import.meta.url).resolve("@sqlite.org/sqlite-wasm/sqlite3.wasm");
  useSqlite(await WebAssembly.compile(readFileSync(file)));
});

test("a fragment keeps its data over a sleep, and each application has its own", async () => {
  const fragment = await counter(new URL("file:///"));
  expect(fragment.version).toBe("1.2.3");
  const [one, two] = [await testApplication([fragment]), await testApplication([fragment])];
  expect(await one.run(Add, { by: 2 })).toBe(2);
  await one.sleep();
  expect(await one.run(Add, { by: 1 })).toBe(3);
  expect(await two.run(Add, { by: 5 })).toBe(5);
  await Promise.all([one.host.close(), two.host.close()]);
});

test("an upgrade finds the data of the version before", async () => {
  const fragment = await counter(new URL("file:///"));
  await upgradeKeeps([fragment], {
    write: (app) => app.run(Add, { by: 4 }),
    read: (app) => app.run(Add, { by: 0 }),
  });
});

test("shipped files are refused: they are in a folder", async () => {
  await expect(testApplication([], { shipped: "/x" })).rejects.toThrow("only Node has");
});
