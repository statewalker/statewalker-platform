// @statewalker/devkit.app.node/hosts' cellb-server: CellB serving the platform's Worker over HTTP in a process of its own,
// the server `node scripts/run.ts bun` runs the scenario against on Bun (statewalker-root#738).
// Here it is checked under the runtime `CELLB_SERVER_RUNTIME` names (default this Node): a process
// restart keeps an app runtime's files, and the WebSocket upgrade reaches the runtime's view hub.

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { socketPort } from "@statewalker/core.host";
import { Subscriber } from "@statewalker/core.host/testing";
import { issueToken } from "@statewalker/core.sdk/access/tokens";
import { cellbProject, cellbServerScript, viaFetch } from "@statewalker/devkit.app.node/hosts";
import { ShowExplorer } from "@statewalker/system.explorer/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { buildWorkerd, root } from "../scripts/build.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "alice/notes";
const PORT = 8796;
const BASE = `http://127.0.0.1:${PORT}`;
const RUNTIME = process.env.CELLB_SERVER_RUNTIME ?? process.execPath;

let dir: string;
let folder: string;
let proc: ChildProcess | undefined;

beforeAll(async () => {
  if (!existsSync(`${root}workerd/worker-node.js`)) await buildWorkerd();
  dir = mkdtempSync(`${tmpdir()}/cellb-server-`);
  folder = cellbProject(root, `${dir}/project`, { DEBUG_API: "1" });
}, 120_000);

afterAll(async () => {
  await stop();
  rmSync(dir, { recursive: true, force: true });
});

async function start() {
  proc = spawn(RUNTIME, [cellbServerScript(), folder, `${dir}/data`, String(PORT)], {
    stdio: ["ignore", "inherit", "inherit"],
  });
  for (let i = 0; i < 300; i++) {
    if (proc.exitCode !== null) throw new Error(`the server exited: ${proc.exitCode}`);
    try {
      await fetch(`${BASE}/`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error("the server did not start");
}

async function stop() {
  const p = proc;
  proc = undefined;
  if (!p || p.exitCode !== null) return;
  const exited = new Promise((r) => p.once("exit", r));
  p.kill("SIGTERM");
  await exited;
}

const fetcher = (req: Request) => fetch(req.url.replace("http://local", BASE), req);

/** A session token as the server signs them: its project folder holds the key. The Worker is the one
 * a deployment gets, without the development sign-in. */
const login = async (user: string) => {
  const { vars } = JSON.parse(readFileSync(`${folder}/wrangler.json`, "utf8"));
  return issueToken(vars.AUTH_SECRET_KEY, user);
};

test("an app runtime's files outlive a process restart", async () => {
  await start();
  const api = viaFetch(fetcher, login);
  await api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.app.files",
  });
  await api("runtime", RT, "call", "resource://notes/kept.md", "system.files/content", "write", [
    "# Kept\n",
  ]);
  await stop();

  await start();
  const again = viaFetch(fetcher, login);
  expect(
    await again("runtime", RT, "call", "resource://notes/kept.md", "system.files/content", "text"),
  ).toBe("# Kept\n");
  expect(((await again("runtime", RT, "describe")) as Json).fragments).toContain("system.files");
}, 120_000);

test("a WebSocket reaches the runtime's view hub", async () => {
  if (!proc) await start();
  const token = await login("alice");
  const ws = new WebSocket(
    `${BASE.replace("http:", "ws:")}/ws/runtime/${encodeURIComponent(RT)}?token=${token}`,
  );
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error("no WebSocket"));
  });
  const tab = new Subscriber("tab", socketPort(ws));
  // a command run over HTTP opens a surface; the subscriber sees its model over the WebSocket
  await viaFetch(fetcher, login)("runtime", RT, "run", ShowExplorer.id, {});
  await tab.until(() => tab.model("explorer")?.rows);
  expect(tab.surfaces()).toContain("explorer");
  ws.close();
}, 60_000);
