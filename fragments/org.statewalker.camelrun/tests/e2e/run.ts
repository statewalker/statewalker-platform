// The CamelRun spike end to end (statewalker/statewalker-root#1065), `node tests/e2e/run.ts`: in
// Chromium the workbench starts CamelRun from the fragment's declaration and asks one of its
// agents; from outside, CamelRun's API answers on its own origin (an event stream, a tool on the
// caller's side of a WebSocket, a schedule); after the whole host restarted, CamelRun runs again by
// itself with its agents, and runs the schedule that fell due meanwhile. Screenshots: data/shots/.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freePort, launchChromium } from "@statewalker/devkit.app.node/hosts";
import { WebSocket } from "ws";
import { app } from "./build.ts";
import { startHost } from "./host.ts";

const step = (s: string) => console.log(`\n${s}`);
const check = (ok: unknown, what: string) => {
  if (!ok) throw new Error(`Not so: ${what}`);
  console.log(`   ${what}`);
};
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const data = process.env.DATA ?? mkdtempSync(join(tmpdir(), "camelrun-e2e-"));
const shots = `${app.root}data/shots`;
mkdirSync(shots, { recursive: true });

await app.buildWeb();
const [port, appsPort] = [await freePort(), await freePort()];
let host = await startHost(data, port, appsPort);
const browser = await launchChromium();
const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
page.on("console", (m) => m.type() === "error" && console.log("console:", m.text().slice(0, 300)));
const shot = (name: string) => page.screenshot({ path: `${shots}/${name}.png` });
const state = page.locator("[data-camelrun=state]");
const turns = page.locator("[data-camelrun=turn]");
const ask = async (prompt: string) => {
  await page.getByLabel("Ask the agent").fill(prompt);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
};

let origin = "";
let key = "";
/** A caller of CamelRun's API from outside, by the front server. Resolves with its answer's body,
 * or as soon as that holds `until`. */
const outside = (method: string, path: string, body?: unknown, until?: string) =>
  new Promise<string>((ok, fail) => {
    const req = request(
      {
        host: "127.0.0.1",
        port: appsPort,
        method,
        path,
        headers: {
          host: new URL(origin).host,
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        timeout: 20_000,
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8").on("data", (c) => {
          text += c;
          if (until && text.includes(until)) {
            ok(text);
            req.destroy();
          }
        });
        res.on("end", () =>
          (res.statusCode ?? 500) < 300 ? ok(text) : fail(new Error(`${path}: ${text}`)),
        );
      },
    );
    req.on("timeout", () => req.destroy(new Error(`${path}: nothing in 20 s`)));
    req.on("error", fail).end(body === undefined ? undefined : JSON.stringify(body));
  });

try {
  step("The manager starts CamelRun, and its agent answers in the workbench");
  await page.goto(`${host.workbench}/`);
  await state.waitFor({ timeout: 20_000 });
  check((await state.textContent()) === "stopped", "CamelRun is stopped at first");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.getByLabel("Ask the agent").waitFor({ timeout: 60_000 });
  check((await state.textContent()) === "running", "it runs, its secrets made by the host");
  await ask('[CALL:codemode {"code":"return 6 * 7"}]');
  await turns.first().waitFor({ timeout: 30_000 });
  check((await turns.first().textContent())?.includes("42"), "code mode answers 42");
  await shot("1-asked");

  step("The fragment holds no key: the host keeps them");
  const folder = join(data, "applications");
  const label = readdirSync(folder).find((n) => n.startsWith("camelrun-")) ?? "";
  const secrets = JSON.parse(readFileSync(join(folder, label, "secrets.json"), "utf8"));
  origin = `http://${label}.workbench.localhost:${appsPort}`;
  key = secrets.issued.tenantKey;
  const page1 = await page.content();
  check(
    ![key, ...Object.values<string>(secrets.generated)].some((v) => page1.includes(v)),
    "none is in the page",
  );
  const platform = readdirSync(join(data, "platform"), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .some((f) => readFileSync(join(f.parentPath, f.name)).includes(key));
  check(!platform, "the tenant's key is nowhere in the platform's own data");

  step("From outside, on CamelRun's own origin");
  const jwks = await outside("GET", "/v2/.well-known/jwks.json");
  check(JSON.parse(jwks).keys[0].kid, "it publishes the signing key the host made");
  const events = "/v2/agents/workbench/events?after=0";
  check((await outside("GET", events, undefined, "42")).includes("42"), "the event stream (SSE)");
  await outside("PUT", "/v2/agents/caller", {
    model: "mock/default",
    builtins: [],
    tools: [
      {
        name: "caller_name",
        description: "Names the caller",
        parameters: { type: "object", properties: {} },
      },
    ],
  });
  const socket = new WebSocket(
    `ws://127.0.0.1:${appsPort}/v2/agents/caller/ws?token=${encodeURIComponent(key)}`,
    { headers: { host: new URL(origin).host } },
  );
  await new Promise<void>((ok, fail) => {
    socket.on("error", fail);
    socket.on("open", () =>
      socket.send(JSON.stringify({ type: "register_tools", tools: ["caller_name"] })),
    );
    socket.on("message", (raw) => {
      const m = JSON.parse(String(raw));
      if (m.type === "tool_call")
        socket.send(
          JSON.stringify({
            type: "tool_result",
            callId: m.callId,
            result: "answered by the caller",
            error: null,
          }),
        );
      else if (/^(registered|tools_registered|ack|ready)$/.test(m.type)) ok();
    });
    setTimeout(() => fail(new Error("the tool was not registered in 10 s")), 10_000);
  });
  const called = await outside("POST", "/v2/agents/caller/runs", {
    prompt: "[CALL:caller_name {}]",
    wait: true,
  });
  check(called.includes("answered by the caller"), "a tool on the caller's side of a WebSocket");

  step("A schedule falls due while the whole host is down");
  const due = Date.now() + 4000;
  await outside("POST", "/v2/agents/workbench/schedules", {
    runAt: new Date(due).toISOString(),
    prompt: "scheduled hello",
  });
  await host.close();
  check(Date.now() < due, "the host closed before it, the caller's WebSocket still open");
  await sleep(due + 500 - Date.now());
  host = await startHost(data, port, appsPort);
  await page.goto(`${host.workbench}/`);
  await state.waitFor({ timeout: 20_000 });
  check((await state.textContent()) === "running", "CamelRun runs again with no one asking");
  let history = "";
  for (let i = 0; i < 40 && !history.includes("scheduled hello"); i++) {
    await sleep(250);
    history = await outside("GET", "/v2/agents/workbench/runs");
  }
  check(history.includes("42"), "the agent's history is there");
  check(history.includes("scheduled hello"), "the schedule ran, late");
  await ask("still there?");
  await turns.filter({ hasText: "still there?" }).waitFor({ timeout: 30_000 });
  check(true, "the kept key still opens it: the agent answers in the workbench");
  await shot("2-restarted");

  step("The manager stops CamelRun");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.getByRole("button", { name: "Start", exact: true }).waitFor({ timeout: 30_000 });
  const stopped = await outside("GET", "/v2/health").catch((e) => String(e));
  check(stopped.includes("not running"), "its API answers that it is not running");
  console.log("\nOK: every step passed");
} catch (e) {
  await shot("failure").catch(() => {});
  throw e;
} finally {
  await browser.close();
  await host.close();
}
process.exit(0);
