// A fragment's test application (./testing): a minimal application of the given fragments, whose
// commands run through the runtime's command API and whose instance keeps its data across a sleep.

import { command, commandToken, defineFragment, defineServer } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { testApplication } from "../src/testing.js";

const Add = commandToken<{ n: number }, { total: number }>("org.example.counter/add");
const server = defineServer({
  add: ({ kv }, n: number) => {
    const total = ((kv.get("total") as number | undefined) ?? 0) + n;
    kv.put("total", total);
    return total;
  },
});
const counter = defineFragment({
  id: "org.example.counter",
  version: "1.0.0",
  server,
  contributes: (f) => [command(Add, async (_scope, { n }) => ({ total: await f.server.add(n) }))],
});

test("a test application runs only the fragments it is given, through their commands", async () => {
  const app = await testApplication([counter as never]);
  expect(app.application.fragments).toEqual(["org.example.counter"]);
  expect((await app.call("describe")).fragments).toEqual(["org.example.counter"]);
  expect(await app.run(Add, { n: 2 })).toEqual({ total: 2 });
  app.sleep();
  expect(await app.run(Add.id, { n: 3 })).toEqual({ total: 5 });
  await expect(app.run("org.example.counter/nothing")).rejects.toThrow();
  app.sleep();
});
