// The cells in one process with a catalog of one fragment: sign-in, a runtime created and run
// through the edge, its state kept across `sleep()`, and the Node files backend registered.

import {
  type Application,
  command,
  commandToken,
  defineFragment,
  newCatalog,
} from "@statewalker/core.kernel";
import { filesBackends } from "@statewalker/core.runtime-storage";
import { expect, test } from "vitest";
import "../src/backends.js";
import { localHost } from "../src/index.js";

const Echo = commandToken<{ text: string }, string>("org.example.echo/echo");
const echo = defineFragment({
  id: "org.example.echo",
  version: "1.0.0",
  contributes: () => [command(Echo, async (_scope, { text }) => `echo: ${text}`)],
});
const app: Application = { id: "org.example.app.echo", version: "1.0.0", fragments: [echo.id] };
const catalog = newCatalog([app], [echo]);

test("a runtime is created and runs a command through the edge; sleep keeps its state", async () => {
  const h = localHost(catalog);
  const alice = await h.login("alice");
  await h.api("runtime", "alice/echo", "create", {
    id: "alice/echo",
    owner: "alice",
    application: app.id,
  });
  const run = async () => {
    const res = await h.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${alice}` },
        body: JSON.stringify({ name: "alice/echo", args: [Echo.id, { text: "hi" }] }),
      }),
    );
    return { status: res.status, body: (await res.json()) as { value?: unknown } };
  };
  expect(await run()).toEqual({ status: 200, body: { value: "echo: hi" } });
  h.sleep();
  expect(await run()).toEqual({ status: 200, body: { value: "echo: hi" } });
});

test("the in-process host registers the s3 backend, and ./backends the node one", () => {
  expect(filesBackends()).toEqual(expect.arrayContaining(["s3", "node"]));
});
