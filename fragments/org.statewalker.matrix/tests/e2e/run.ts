// The Matrix launcher end to end (statewalker/statewalker-root#1039), `node tests/e2e/run.ts` from the
// fragment's folder:
//
// 1. starts `pnpm matrix node` in cellb.dev's apps/matrix (MATRIX_APP, by default a cellb.dev
//    checkout beside this repository's), which serves the Matrix client on localhost:5173 and the
//    homeserver on CellB in Node on 127.0.0.1:8008: the fragment's default settings;
// 2. serves the test application's workbench (application.ts, its layout opening the Matrix view)
//    with the app runtime in this process (devkit's `serve`, the Node host);
// 3. in Chromium, opens the workbench, finds the Matrix view's frame and, in the frame, registers a
//    user, creates a room and sends a message, which the client shows as sent;
// 4. stops the homeserver, presses Retry, and sees the view say that no homeserver answers and
//    name the command that starts it.
//
// The fragment is built first (its dist/: node runs this without a TypeScript resolver):
// `pnpm --filter "@statewalker/fragment.matrix..." run build`. CHROME=/path picks the Chromium.

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { freePort, launchChromium, serve } from "@statewalker/devkit.app-shell.node/hosts";
import { app } from "./build.ts";

const matrixApp = resolve(
  process.env.MATRIX_APP ??
    new URL("../../../../../cellb.dev/apps/matrix", import.meta.url).pathname,
);
if (!existsSync(join(matrixApp, "scripts/launch.ts")))
  throw new Error(
    `No cellb.dev apps/matrix at ${matrixApp}: clone statewalker/cellb.dev beside this repository and run pnpm install there, or set MATRIX_APP`,
  );

const step = (s: string) => console.log(`\n${s}`);

/** `pnpm matrix node` with its defaults; resolves once it printed the client's address. */
function launchMatrix(): Promise<{ child: ChildProcess; client: string }> {
  const data = mkdtempSync(join(tmpdir(), "matrix-e2e-"));
  // its own process group: pnpm, tsx and the homeserver stop together (stopped, below)
  const child = spawn("pnpm", ["matrix", "node", "--data", data], {
    cwd: matrixApp,
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let out = "";
  return new Promise((ok, fail) => {
    const timer = setTimeout(
      () => fail(new Error(`pnpm matrix node printed no client:\n${out}`)),
      90_000,
    );
    const read = (chunk: Buffer) => {
      out += chunk;
      const client = /^Matrix client: (\S+)$/m.exec(out)?.[1];
      if (client) {
        clearTimeout(timer);
        ok({ child, client });
      }
    };
    child.stdout?.on("data", read);
    child.stderr?.on("data", read);
    child.once("exit", (code) => fail(new Error(`pnpm matrix node exited ${code}:\n${out}`)));
  });
}

/** Ctrl-C to the whole group (pnpm does not pass SIGINT on to the script it runs). */
const stopped = (child: ChildProcess) =>
  new Promise<void>((ok) => {
    if (child.exitCode !== null || child.pid === undefined) return ok();
    child.once("exit", () => ok());
    try {
      process.kill(-child.pid, "SIGINT");
    } catch {
      ok();
    }
  });

// the page first (a build): the homeserver then starts with nothing else in its way
const port = await freePort();
const server = await serve(app, "node", port);
step("pnpm matrix node (cellb.dev apps/matrix)");
const matrix = await launchMatrix().catch((e) => {
  server.close();
  throw e;
});
console.log(`   ${matrix.client}`);
const browser = await launchChromium();
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("page error:", e.message));
  step("The workbench opens the Matrix view, which frames the client pointed at the homeserver");
  await page.goto(`http://127.0.0.1:${port}/`);
  const frameEl = page.locator('iframe[title="Matrix"]');
  await frameEl.waitFor({ timeout: 60_000 });
  const src = await frameEl.getAttribute("src");
  if (src !== "http://localhost:5173/__cellb/client.html?hs=http%3A%2F%2F127.0.0.1%3A8008")
    throw new Error(`The frame's address: ${src}`);
  console.log(`   ${src}`);

  step("In the frame: register, create a room, send a message");
  const frame = page.frameLocator('iframe[title="Matrix"]');
  await frame.locator("body[data-ready=true]").waitFor();
  const user = `e2e-${Date.now().toString(36)}`;
  await frame.locator("#user").fill(user);
  await frame.locator("#password").fill("correct horse battery");
  await frame.getByRole("button", { name: "Register", exact: true }).click();
  await frame.locator("body[data-user]").waitFor({ timeout: 30_000 });
  const who = await frame.locator("body").getAttribute("data-user");
  console.log(`   registered ${who}`);
  await frame.locator("#room-name").fill("From the workbench");
  await frame.getByRole("button", { name: "Create room" }).click();
  await frame
    .locator("#room-title", { hasText: "From the workbench" })
    .waitFor({ timeout: 30_000 });
  console.log("   created the room");
  await frame.locator("#composer").fill("hello from the Matrix view");
  await frame.getByRole("button", { name: "Send" }).click();
  await frame
    .locator('#timeline .msg[data-status="sent"]', { hasText: "hello from the Matrix view" })
    .waitFor({ timeout: 30_000 });
  console.log("   sent the message; the client shows it sent");

  step("The homeserver stops: Retry says that nothing answers and names the command");
  await stopped(matrix.child);
  await page.getByRole("button", { name: "Retry" }).click();
  await page
    .getByText("No Matrix homeserver answers at http://127.0.0.1:8008.", { exact: false })
    .waitFor({ timeout: 30_000 });
  await page.getByText("Start it with pnpm matrix node", { exact: false }).waitFor();
  console.log("   the view says so, and names pnpm matrix node");
  console.log("\nOK: every step passed");
} catch (e) {
  await browser
    .contexts()[0]
    ?.pages()[0]
    ?.screenshot({ path: join(app.root, "data-e2e-failure.png") })
    .catch(() => {});
  throw e;
} finally {
  await browser.close();
  server.close();
  await stopped(matrix.child);
}
process.exit(0);
