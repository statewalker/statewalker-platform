// The Hello view with no client half (statewalker/statewalker-root#1007): its tab's title and icon
// come from its view type (`viewType({ title, icon })`), which the hub sends with its surface; and
// it reloads on the typed change its type declares (`on: [GreetingsChanged]`), whoever greets: a
// command, an agent over MCP, or the server part's Workflow, across a sleep of the runtime.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { toolName } from "@statewalker/core.sdk";
import jobs from "@statewalker/system.jobs";
import { JOB_TYPE } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { Greet, GreetLater, Hello, ShowHello } from "../src/api.js";

// its halves paired by its entries (`.` and `./server`), as the host pairs them
const hello = await fragmentPackage(new URL("..", import.meta.url));

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

async function opened() {
  const app = await testApplication([l10n, workbench, jobs, hello], { owner: "alice" });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = (await app.run(ShowHello)) as { surfaceId: string };
  await tab.until(() => tab.model(surfaceId)?.count === "Greetings so far: 0");
  return { app, tab, surfaceId };
}

test("the fragment has no client half: its tab's title and icon come with its surface", async () => {
  expect(hello.client).toBeUndefined();
  const { tab, surfaceId } = await opened();
  expect(tab.model(surfaceId).surface).toEqual({
    type: Hello.type,
    title: "Hello",
    icon: "info",
    // a person may put any view of the View menu in a place of theirs
    by: ShowHello.id,
  });
}, 60_000);

test("the open view reloads on a greeting by a command", async () => {
  const { app, tab, surfaceId } = await opened();
  await app.run(Greet, { name: "Ada" });
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 1");
}, 60_000);

test("the open view reloads on a greeting by an agent, through an MCP tool call", async () => {
  const { app, tab, surfaceId } = await opened();
  const token = await app.host.login("alice");
  const V = "2026-07-28";
  const name = toolName(Greet.id);
  const res = await app.host.fetch(
    new Request(`http://local/runtimes/${app.runtime}/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": V,
        "mcp-method": "tools/call",
        "mcp-name": name,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name,
          arguments: { name: "Ada" },
          _meta: {
            "io.modelcontextprotocol/protocolVersion": V,
            "io.modelcontextprotocol/clientInfo": { name: "test-agent", version: "1.0.0" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
    }),
  );
  const reply = (await res.json()) as Json;
  expect(reply.result?.isError ?? false).toBe(false);
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 1");
}, 60_000);

test("the open view reloads on a greeting by the server part's Workflow, across a sleep", async () => {
  const { app, surfaceId } = await opened();
  await app.run(GreetLater, { name: "Lin", seconds: 3 });
  // the runtime sleeps while the Workflow waits; a page that comes back sees its greeting
  app.sleep();
  const tab = new Subscriber("tab-2", await app.connect());
  await tab.until(() => tab.model(surfaceId)?.count === "Greetings so far: 0");
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 1", 20_000);
}, 60_000);

test("a greeting later survives a restart of the server part while its Workflow waits", async () => {
  const { app, surfaceId } = await opened();
  await app.run(GreetLater, { name: "Lin", seconds: 2 });
  // the run has reached the server part by now, and must reach it anew
  await new Promise((done) => setTimeout(done, 500));
  app.sleep();
  const tab = new Subscriber("tab-2", await app.connect());
  await tab.until(() => tab.model(surfaceId)?.count === "Greetings so far: 1", 20_000);
}, 60_000);

test("a greeting later shows its job in the view, for the member who asked alone", async () => {
  const { tab, surfaceId } = await opened();
  await tab.write(surfaceId, "/name", "Lin");
  expect(await tab.act(surfaceId, "greetLater")).toEqual({ ok: true });
  const inSlot = () =>
    tab.surfaces().filter((id: string) => tab.model(id)?.surface?.in?.view === surfaceId);
  await tab.until(() => inSlot().length === 1);
  const first = inSlot()[0] as string;
  expect(tab.model(first).surface).toMatchObject({ type: JOB_TYPE, in: { slot: "job" } });
  expect(tab.model(first).job).toMatchObject({ title: "Greet Lin" });
  // the next takes its place
  await tab.act(surfaceId, "greetLater");
  await tab.until(() => inSlot().length === 1 && inSlot()[0] !== first);
  // it goes with the view
  await tab.act(surfaceId, "close");
  await tab.until(() => !inSlot().length);
}, 60_000);
