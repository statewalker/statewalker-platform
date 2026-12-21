// A fragment's test application (./testing): a minimal application of the given fragments, whose
// commands run through the runtime's command API and whose instance keeps its data across a sleep.

import {
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  type Remote,
  type ServerContext,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { expect, test } from "vitest";
import { testApplication } from "../src/testing.js";

const Add = commandToken("org.example.counter/add", {
  title: "Add",
  input: s.json<{ n: number }>({ type: "object" }),
  output: s.json<{ total: number }>({ type: "object" }),
});
const state = { total: s.number({ default: 0 }) };
type Ctx = ServerContext<typeof state>;
const server = defineServer(
  {
    add: ({ state }: Ctx, n: number) => {
      const total = state.get("total") + n;
      state.put("total", total);
      return total;
    },
  },
  { state },
);
const Counter = adapterToken<Remote<typeof server>>("org.example.counter/server");
const counter = defineFragment({
  id: "org.example.counter",
  server,
  contributes: [
    adapter<Remote<typeof server>, typeof server>(Counter, (f) => f.server),
    command(Add, async (ctx, { n }) => ({ total: await ctx.get(Counter).add(n) })),
  ],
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
