// A host's server process on its port (statewalker/statewalker-platform#545): when another process
// already serves the port, the scenario must never run against that other server. `pnpm -r test`
// runs several packages at once; two of them running workerd on one fixed port made the second
// probe the first's Worker ("No application …").

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, test } from "vitest";
import { freePort, runServer, SERVER_PORTS } from "../src/hosts/run.js";

let other: Server | undefined;
afterEach(() => other?.close());

/** Another application's server, answering on a port of its own. */
async function otherServer(): Promise<number> {
  other = createServer((_, res) => res.end("another application"));
  await new Promise<void>((r) => other?.listen(0, "127.0.0.1", r));
  return (other.address() as AddressInfo).port;
}

test("a port another process serves fails the run; the scenario never runs against that other server", async () => {
  const port = await otherServer();
  let ran = false;
  // a process that cannot bind (the port is taken) and exits, as workerd does
  const run = runServer(
    async () => {
      ran = true;
    },
    "workerd",
    port,
    process.execPath,
    ["-e", "setTimeout(() => process.exit(1), 200)"],
  );
  await expect(run).rejects.toThrow(/served by another process: workerd needs it/);
  expect(ran).toBe(false);
}, 30_000);

test("a server process that exits before it serves fails the run at once", async () => {
  let ran = false;
  const started = Date.now();
  const run = runServer(
    async () => {
      ran = true;
    },
    "workerd",
    await freePort(),
    process.execPath,
    ["-e", "process.exit(3)"],
  );
  await expect(run).rejects.toThrow(
    /workerd exited before it served on 127\.0\.0\.1:\d+ \(code 3\)/,
  );
  expect(ran).toBe(false);
  expect(Date.now() - started).toBeLessThan(10_000); // not the 60 s a server that never starts takes
}, 30_000);

test("a browser opens every port freePort may give: the last one it blocks is 10080", async () => {
  await expect(fetch("http://127.0.0.1:10080/")).rejects.toMatchObject({
    cause: { message: "bad port" },
  });
  expect(SERVER_PORTS.from).toBeGreaterThan(10_080);
});

test("freePort gives a port nothing listens on", async () => {
  const taken = await otherServer();
  const ports = await Promise.all([freePort(), freePort(), freePort()]);
  expect(ports).not.toContain(taken);
  for (const port of ports) {
    // not one the system may hand to the server's own other listeners meanwhile
    expect(port).toBeLessThan(32_768);
    // nothing answers there
    await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
  }
});
