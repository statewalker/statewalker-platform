// A fragment's `start` (statewalker/statewalker-root#880): it runs once an app runtime has
// assembled its workspace (the first call of a wake), as the runtime's own work, with the
// fragment's link; when the workspace is replaced (another fragment installed or removed) the
// old one's stops run before the new one's starts; a sleep starts it again on the next call.

import { command, commandToken, defineFragment } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { testApplication } from "../src/testing.js";

const log: string[] = [];
let workspaces = 0;

const Ping = commandToken<Record<string, never>, string>("org.example.starts/ping", {
  access: "read",
});
const starts = defineFragment({
  id: "org.example.starts",
  version: "1.0.0",
  title: "Starts",
  contributes: () => [command(Ping, async () => "pong", "Ping")],
  start: (scope, f) => {
    const n = ++workspaces;
    log.push(`start ${n} ${f.id} ${scope.caller === undefined ? "runtime" : "caller"}`);
    return () => log.push(`stop ${n}`);
  },
});
const other = defineFragment({ id: "org.example.other", version: "1.0.0", title: "Other" });

test("start runs once per assembled workspace; a replaced one stops first; a sleep starts again", async () => {
  log.length = 0;
  const app = await testApplication([starts], { offered: [other] });
  expect(await app.run(Ping)).toBe("pong");
  await app.run(Ping);
  expect(log).toEqual(["start 1 org.example.starts runtime"]);

  await app.call("install", other.id);
  expect(log.slice(1)).toEqual(["stop 1", "start 2 org.example.starts runtime"]);
  await app.call("remove", other.id);
  expect(log.slice(3)).toEqual(["stop 2", "start 3 org.example.starts runtime"]);

  await app.sleep();
  await app.run(Ping);
  expect(log.slice(5)).toEqual(["start 4 org.example.starts runtime"]);
  await app.host.close();
}, 60_000);
