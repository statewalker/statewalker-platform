// The kitchen sink installed on a server (../server/README.md), by its own commands: the build its
// hosts run, a new installation with its switches set, its first person let in by a link, a script
// run there, and a project's own pages on the domain for them.

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiPath } from "@statewalker/core.host";
import { inviteIn, proofOf } from "@statewalker/core.sdk/access/sign-in";
import { freePort } from "@statewalker/devkit.app.node/hosts";
import { generatePersonKey } from "@statewalker/httpeers-person";
import { afterAll, expect, test } from "vitest";
import { kitchenSinkApp } from "../application.ts";
import { buildWeb, buildWorkerd, root } from "../scripts/build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the server's answers, as JSON
type Json = any;

const HOST = "kitchen.example.org";
const RT = "ann/kitchen-sink";
const dir = mkdtempSync(join(tmpdir(), "kitchen-sink-server-"));
let running: ChildProcess | undefined;
afterAll(() => {
  running?.kill("SIGKILL");
  rmSync(dir, { recursive: true, force: true });
});

const script = `${root}scripts/server.ts`;
const server = (...args: string[]) => {
  const done = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  if (done.status !== 0) throw new Error(done.stderr);
  return done.stdout.trim();
};

test("installed: a person let in runs a script, and projects' pages have a domain of their own", {
  timeout: 300_000,
}, async () => {
  await buildWorkerd();
  await buildWeb();
  // as its container's image is built: a start takes the Worker's bundle from here
  server("prepare");
  const prepared = `${root}workerd/prepared/prepared.json`;
  const made = statSync(prepared).mtimeMs;
  const home = join(dir, "kitchen-sink");
  server("init", home, `https://${HOST}`);
  const port = await freePort();
  const file = join(home, "settings.env");
  const set = { PORT: port, STATEWALKER_SCRIPTS: "on", SESSION_ZONE: `s.${HOST}` };
  let settings = readFileSync(file, "utf8");
  // off until the operator says otherwise
  expect(settings).toMatch(/^STATEWALKER_SCRIPTS=off$/m);
  expect(settings).toMatch(/^STATEWALKER_INSTALLS=off$/m);
  for (const [name, value] of Object.entries(set))
    settings = settings.replace(new RegExp(`^${name}=.*$`, "m"), `${name}=${value}`);
  writeFileSync(file, settings);

  const child = spawn(process.execPath, [script, "start", home]);
  running = child;
  await new Promise<void>((ready, failed) => {
    let said = "";
    child.stderr.on("data", (d) => {
      said += d;
    });
    child.stdout.on("data", (d) => String(d).includes("http://") && ready());
    child.on("exit", () => failed(new Error(`the server ended: ${said}`)));
  });
  // its settings are no part of the bundle: it was not made again
  expect(statSync(prepared).mtimeMs).toBe(made);
  const post = async (path: string, body: object, token?: string): Promise<Json> => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: "POST",
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: JSON.stringify(body),
    });
    const reply = (await res.json()) as Json;
    if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(reply)}`);
    return reply;
  };
  const get = (host: string, path: string) =>
    new Promise<string>((resolve, reject) => {
      request({ host: "127.0.0.1", port, path, headers: { host } }, (res) => {
        let body = "";
        res.on("data", (d) => {
          body += d;
        });
        res.on("end", () => resolve(body));
      })
        .on("error", reject)
        .end();
    });

  // its page names the domain, whose names answer with the session shell
  expect(await get(HOST, "/")).toContain(`content="https://{name}.s.${HOST}"`);
  expect(await get(`pv-abc.s.${HOST}`, "/relay.html")).toContain("session relay");

  const invite = inviteIn(server("invite", home, "ann"))?.invite as string;
  const key = await generatePersonKey();
  const { challenge } = await post("/auth/challenge", {});
  const signature = await proofOf(key, {
    purpose: "enroll",
    host: HOST,
    subject: invite,
    challenge,
  });
  const { token } = await post("/auth/enroll", { invite, person: key.id, challenge, signature });
  await post(
    apiPath("runtime", "create", RT),
    { name: RT, args: [{ id: RT, owner: "ann", application: kitchenSinkApp.id }] },
    token,
  );
  const run = async (id: string, args: object) =>
    (await post(apiPath("runtime", "run", RT), { name: RT, args: [id, args] }, token)).value;
  for (const path of ["tools/.project/manifest.json", "tools/visits.ts"])
    await run("system.files/write", {
      uri: `resource://notes/${path}`,
      base64: readFileSync(`${root}web/assets/samples/${path}`).toString("base64"),
    });
  await run("org.statewalker.build/build", { project: "tools" });
  const ended = await run("org.statewalker.scripts/run", {
    project: "tools",
    file: "visits.ts",
    input: ["Ann"],
  });
  expect(ended.state).toBe("ok");

  const exit = new Promise((r) => child.on("exit", r));
  child.kill("SIGTERM");
  expect(await exit).toBe(0);
});
