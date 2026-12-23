// The Matrix spike end to end (statewalker/statewalker-root#1066), `node tests/e2e/managed.ts`: in
// Chromium, the workbench starts matrix-workers from the fragment's declaration. Alice, in the
// workbench's frame, and Bob, in a browser of his own, use it with apps/matrix's Matrix client as
// that app's own tests do; a call's WebSocket opens through the host; Alice administers it in the
// frame; after the whole host restarted it runs again with everything. Screenshots: data/shots/.

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { freePort, launchChromium } from "@statewalker/devkit.app.node/hosts";
import { ID } from "@statewalker/fragment.matrix/api";
import type { FrameLocator, Page } from "playwright-core";
import { app } from "./build.ts";
import { folder, startHost } from "./host.ts";

const step = (s: string) => console.log(`\n${s}`);
const check = (ok: unknown, what: string) => {
  if (!ok) throw new Error(`Not so: ${what}`);
  console.log(`   ${what}`);
};
const data = process.env.DATA ?? mkdtempSync(join(tmpdir(), "matrix-e2e-"));
const shots = `${app.root}data/shots`;
mkdirSync(shots, { recursive: true });
const PASSWORD = "correct horse battery";

await app.buildWeb();
const [port, appsPort] = [await freePort(), await freePort()];
// the client: a page of apps/matrix, not of the homeserver; its Vite serves it where the
// fragment's `client` setting expects it
const vite = spawn(
  process.execPath,
  [join(folder, "node_modules/vite/bin/vite.js"), "--config", "browser/vite.config.ts"],
  { cwd: folder, stdio: ["ignore", "ignore", "inherit"] },
);
let host = await startHost(data, port, appsPort);
const browser = await launchChromium();
const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
context.setDefaultTimeout(20_000);
const page = await context.newPage();
page.on("pageerror", (e) => console.log("page error:", e.message));

type Client = Page | FrameLocator;
const signIn = async (c: Client, how: "Register" | "Log in", user: string) => {
  await c.locator("body[data-ready=true]").waitFor({ timeout: 60_000 });
  await c.locator("#user").fill(user);
  await c.locator("#password").fill(PASSWORD);
  await c.getByRole("button", { name: how, exact: true }).click();
  await c.locator("body[data-user]").waitFor();
  return (await c.locator("body").getAttribute("data-user")) as string;
};
const send = async (c: Client, text: string) => {
  await c.locator("#composer").fill(text);
  await c.getByRole("button", { name: "Send" }).click();
};
const seen = (c: Client, sender: string, text: string) =>
  c.locator(`#timeline .msg[data-sender="${sender}"]`, { hasText: text }).waitFor();
const state = page.locator("[data-matrix=state]");
const chat = page.frameLocator('iframe[title="Matrix"]');

try {
  step("The manager starts the homeserver");
  await page.goto(`${host.workbench}/`);
  await state.waitFor({ timeout: 60_000 });
  check((await state.textContent()) === "stopped", "it is stopped at first");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  const frame = page.locator('iframe[title="Matrix"]');
  await frame.waitFor({ timeout: 60_000 });
  const src = (await frame.getAttribute("src")) as string;
  const hs = new URL(src).searchParams.get("hs") as string;
  const name = new URL(hs).host;
  check(
    name.endsWith(`.workbench.localhost:${appsPort}`),
    `the client uses the fragment's own homeserver: ${hs}`,
  );

  step("Alice in the workbench, Bob in a browser of his own (apps/matrix's scenario)");
  const alice = await signIn(chat, "Register", "alice");
  check(alice === `@alice:${name}`, `registered ${alice}`);
  const bobs = await browser.newContext();
  bobs.setDefaultTimeout(20_000);
  const bobPage = await bobs.newPage();
  await bobPage.goto(src);
  const bob = await signIn(bobPage, "Register", "bob");
  await chat.locator("#room-name").fill("From the workbench");
  await chat.locator("#room-invite").fill(bob);
  await chat.getByRole("button", { name: "Create room" }).click();
  await chat.locator("#room-title", { hasText: "From the workbench" }).waitFor();
  const invite = bobPage.locator('#rooms li[data-membership="invite"]');
  await invite.getByRole("button", { name: "Join" }).click({ timeout: 40_000 });
  await bobPage.locator("#room-title", { hasText: "From the workbench" }).waitFor();
  await send(chat, "hello from the workbench");
  await seen(bobPage, alice, "hello from the workbench");
  await send(bobPage, "hi alice, bob here");
  await seen(chat, bob, "hi alice, bob here");
  check(true, "an invite and messages both ways");
  await page.screenshot({ path: `${shots}/1-chat.png` });

  step("Media (R2), and what only the database can set");
  // as any client of another origin: from Bob's page, with a token of its own
  const asBob = (method: string, path: string, body?: unknown) =>
    bobPage.evaluate(
      async ([base, password, method, path, body]) => {
        const post = (token?: string) => ({
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        });
        const login = await fetch(`${base}/_matrix/client/v3/login`, {
          method: "POST",
          headers: post(),
          body: JSON.stringify({
            type: "m.login.password",
            identifier: { type: "m.id.user", user: "bob" },
            password,
          }),
        });
        const { access_token } = await login.json();
        const r = await fetch(`${base}${path}`, {
          method: method as string,
          headers: post(access_token),
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        return { status: r.status, text: await r.text() };
      },
      [hs, PASSWORD, method, path, body] as const,
    );
  const joined = JSON.parse((await asBob("GET", "/_matrix/client/v3/joined_rooms")).text);
  const room = encodeURIComponent(joined.joined_rooms[0]);
  const start = `/_matrix/client/v3/rooms/${room}/call/start`;
  const up = await asBob("POST", "/_matrix/media/v3/upload?filename=a.json", { kept: "in R2" });
  const uri = JSON.parse(up.text).content_uri as string;
  const down = await asBob("GET", `/_matrix/client/v1/media/download/${uri.slice(6)}`);
  check(down.text === '{"kept":"in R2"}', "a file uploaded and read back");
  const off = await asBob("POST", start);
  check(off.status === 500, `without the owner's keys: ${JSON.parse(off.text).error}`);
  // made-up keys: enough for the signaling socket, not for Cloudflare's media servers
  const index = JSON.parse(readFileSync(`${data}/applications/applications.json`, "utf8"));
  const [label, { appRuntime }] = Object.entries(index)[0] as [string, { appRuntime: string }];
  const control = host.applications.of(appRuntime, ID);
  if (!control) throw new Error("no application");
  await control.secret("callsAppId", "app");
  await control.secret("callsAppSecret", "made up");
  await control.stop();
  await control.start();
  const broken = await asBob("POST", start);
  check(broken.status === 500, "with keys, a call still fails: matrix-workers' own error");
  await control.stop();
  // matrix-workers makes nobody an administrator: its guide sets the flag in D1 by hand
  const stored = join(data, "applications", label, "storage");
  const files = readdirSync(stored, { recursive: true, encoding: "utf8" });
  const d1 = files
    .filter((f) => /\.(sqlite|db)$/.test(f))
    .find((f) => {
      const db = new DatabaseSync(join(stored, f), { readOnly: true });
      const has = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'idp_providers'").get();
      db.close();
      return has;
    });
  if (!d1) throw new Error(`No D1 in ${files.join(" ")}`);
  const db = new DatabaseSync(join(stored, d1));
  db.prepare("UPDATE users SET admin = 1 WHERE user_id = ?").run(alice);
  // its calls read a column `type` its own schema does not have, so no call ever starts: the
  // column and one call are put there by hand, and the code that opens the socket stays its own
  db.exec("ALTER TABLE events ADD COLUMN type TEXT");
  db.prepare(
    `INSERT INTO events (event_id, room_id, sender, event_type, type, content, origin_server_ts,
       depth, auth_events, prev_events)
     VALUES ('call_c1', ?, ?, 'm.call.state', 'm.call.state', '{}', 0, 0, '[]', '[]')`,
  ).run(joined.joined_rooms[0], bob);
  db.close();
  await control.start();

  step("A call's WebSocket");
  const replies = await bobPage.evaluate(
    (url) =>
      new Promise<string[]>((ok, fail) => {
        const ws = new WebSocket(url);
        ws.binaryType = "arraybuffer";
        const got: string[] = [];
        ws.onerror = () => fail(new Error("the socket failed"));
        ws.onopen = () => {
          ws.send("not json");
          ws.send(new Uint8Array([1, 2]));
        };
        ws.onmessage = (e) => {
          got.push(JSON.parse(e.data).code);
          if (got.length === 2) ws.close();
        };
        ws.onclose = () => ok(got);
      }),
    `${hs.replace("http", "ws")}/calls/c1/ws`,
  );
  check(
    replies.join() === "INVALID_JSON,INVALID_MESSAGE",
    `its Durable Object answers on the socket: ${replies.join(", ")}`,
  );

  step("Alice administers it, in the frame");
  await page.reload();
  await page.getByRole("button", { name: "Administration" }).click();
  const admin = page.frameLocator('iframe[title="Matrix administration"]');
  await admin.locator("#loginUsername").fill("alice");
  await admin.locator("#loginPassword").fill(PASSWORD);
  await admin.locator("#loginForm button").first().click();
  await admin.locator("#loginScreen").waitFor({ state: "hidden" });
  await admin.getByText("Users").first().click();
  await admin.getByText(bob).first().waitFor();
  check(true, "signed in; its users are listed");
  await page.screenshot({ path: `${shots}/2-admin.png` });
  // an identity provider's secret: encrypted with the key the host made
  const idp = createServer((_, res) => {
    const issuer = `http://127.0.0.1:${(idp.address() as AddressInfo).port}`;
    res.setHeader("content-type", "application/json").end(
      JSON.stringify({
        issuer,
        authorization_endpoint: `${issuer}/a`,
        token_endpoint: `${issuer}/t`,
        jwks_uri: `${issuer}/j`,
      }),
    );
  });
  await new Promise<void>((ok) => idp.listen(0, "127.0.0.1", ok));
  const framed = page.frames().find((f) => f.url().startsWith(`${hs}/admin`));
  const added = await framed?.evaluate(
    async (issuer_url) => {
      const r = await fetch("/admin/api/idp/providers", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${localStorage.getItem("admin_token")}`,
        },
        body: JSON.stringify({ name: "x", issuer_url, client_id: "x", client_secret: "x" }),
      });
      return `${r.status} ${await r.text()}`;
    },
    `http://127.0.0.1:${(idp.address() as AddressInfo).port}`,
  );
  idp.close();
  check(added?.startsWith("200"), `the generated key encrypts a provider's secret: ${added}`);

  step("The whole host restarts");
  await host.close();
  host = await startHost(data, port, appsPort);
  await page.goto(`${host.workbench}/`);
  await state.waitFor();
  check((await state.textContent()) === "running", "it runs again with no one asking");
  check((await signIn(chat, "Log in", "alice")) === alice, "the same address, the same user");
  await chat.locator('#rooms li[data-membership="join"]').click();
  await seen(chat, alice, "hello from the workbench");
  await seen(chat, bob, "hi alice, bob here");
  check(true, "the room and its history are there");
  await send(chat, "after the restart");
  await seen(bobPage, alice, "after the restart");
  check(true, "Bob's page, never reloaded, gets a new message");

  step("The manager stops it");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.locator("[data-matrix=state]", { hasText: "stopped" }).waitFor();
  const after = await bobPage.goto(`${hs}/_matrix/client/versions`);
  check(after?.status() === 503, "its address answers 503");
  console.log("\nOK: every step passed");
} catch (e) {
  await page.screenshot({ path: `${shots}/failure.png` }).catch(() => {});
  throw e;
} finally {
  await browser.close();
  await host.close();
  vite.kill();
}
process.exit(0);
