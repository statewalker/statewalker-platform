// The Chat installed on a server (../server/README.md, statewalker/statewalker-platform#696), by its own
// commands: a new installation, its first person let in by a link, a copy made while it is stopped,
// and the copy brought back elsewhere, which signs the same person in and answers the same question
// with the same citations.

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiPath } from "@statewalker/core.host";
import {
  deviceSubject,
  ENTER,
  inviteIn,
  type ProofSubject,
  proofOf,
  setupSubject,
} from "@statewalker/core.sdk/access/sign-in";
import { freePort } from "@statewalker/devkit.app.node/hosts";
import { Ask } from "@statewalker/fragment.wiki/api";
import { generatePersonKey } from "@statewalker/httpeers-person";
import { WriteFile } from "@statewalker/system.files/api";
import { afterAll, expect, test } from "vitest";
import { chatApp } from "../application.ts";
import { buildWeb, buildWorkerd, root } from "../scripts/build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the server's answers, as JSON
type Json = any;

const HOST = "chat.example.org";
const RT = "ann/chat";
const dir = mkdtempSync(join(tmpdir(), "chat-server-"));
const running = new Set<ChildProcess>();
afterAll(() => {
  for (const child of running) child.kill("SIGKILL");
  rmSync(dir, { recursive: true, force: true });
});

const script = `${root}scripts/server.ts`;
/** Runs a server command to its end: what it printed, or throws what it said. */
const server = (...args: string[]) => {
  const done = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  if (done.status !== 0) throw new Error(done.stderr);
  return done.stdout.trim();
};

/** Starts the installation in `folder`: its port, and how to stop it as a service manager does. */
async function start(folder: string) {
  const port = await freePort();
  const file = join(folder, "settings.env");
  writeFileSync(file, readFileSync(file, "utf8").replace(/^PORT=.*$/m, `PORT=${port}`));
  const child = spawn(process.execPath, [script, "start", folder]);
  running.add(child);
  await new Promise<void>((ready, failed) => {
    let said = "";
    child.stderr.on("data", (d) => {
      said += d;
    });
    child.stdout.on("data", (d) => String(d).includes("http://") && ready());
    child.on("exit", () => failed(new Error(`the server ended: ${said}`)));
  });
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
  return {
    port,
    post,
    stop: async () => {
      const ended = new Promise((r) => child.on("exit", r));
      child.kill("SIGTERM");
      expect(await ended).toBe(0);
      running.delete(child);
    },
  };
}
type Running = Awaited<ReturnType<typeof start>>;

test("installed, copied and restored: the same person asks the same question", {
  timeout: 240_000,
}, async () => {
  await buildWorkerd();
  await buildWeb();
  const [home, file, copy] = [join(dir, "chat"), join(dir, "chat.tar.gz"), join(dir, "restored")];

  server("init", home, `https://${HOST}`);
  expect(statSync(join(home, "settings.env")).mode & 0o777).toBe(0o600);
  expect(statSync(home).mode & 0o777).toBe(0o700);
  expect(() => server("init", home, `https://${HOST}`)).toThrow(/not empty/);

  const key = await generatePersonKey();
  const proof = async (
    at: Running,
    purpose: ProofSubject["purpose"],
    subject: string,
    by = key,
  ) => {
    const { challenge } = await at.post("/auth/challenge", {});
    const signature = await proofOf(by, { purpose, host: HOST, subject, challenge });
    return { person: by.id, challenge, signature };
  };
  const run = async (at: Running, token: string, command: { id: string }, args: object) =>
    (await at.post(apiPath("runtime", "run", RT), { name: RT, args: [command.id, args] }, token))
      .value;

  let at = await start(home);
  // its page is served, and nobody signs in by a name alone
  expect(await (await fetch(`http://127.0.0.1:${at.port}/`)).text()).toContain("<html");
  await expect(at.post("/auth/dev-login", { user: "ann" })).rejects.toThrow(/404/);
  // the first visitor keeps the server, and nobody does after her
  const setUp = async () =>
    at.post("/auth/setup", {
      name: "ann",
      ...(await proof(at, "enroll", setupSubject("ann"))),
    });
  // a server that let people in before it kept their list has no first visitor, whatever it is told
  await at.stop();
  writeFileSync(join(home, "names.txt"), "old\n");
  at = await start(home);
  await expect(setUp()).rejects.toThrow(/409/);
  await at.stop();
  writeFileSync(join(home, "names.txt"), "");
  at = await start(home);
  const { token, keeper } = await setUp();
  // ended before it listed her: she signs in all the same
  await at.stop();
  writeFileSync(join(home, "names.txt"), "");
  at = await start(home);
  await at.post("/auth/sign-in", { name: "ann", ...(await proof(at, "sign-in", "ann")) });
  expect(readFileSync(join(home, "names.txt"), "utf8")).toBe("ann\n");
  expect(keeper).toBe(true);
  await expect(
    at.post("/auth/setup", { name: "zoe", ...(await proof(at, "enroll", setupSubject("zoe"))) }),
  ).rejects.toThrow(/4\d\d/);
  const asked = { name: "ann", ask: "invite-person", about: "bob" };
  const made = await at.post("/auth/people", {
    ...asked,
    ...(await proof(at, "device", deviceSubject("invite-person", "ann", "bob"))),
  });
  // the command makes the same kind of link
  const link = server("invite", home, "bob");
  expect(link.startsWith(`https://${HOST}/`)).toBe(true);
  for (const invite of [made.invite, inviteIn(link)?.invite])
    expect(await at.post("/auth/invited", { invite })).toMatchObject({ name: "bob" });
  await at.post(
    apiPath("runtime", "create", RT),
    { name: RT, args: [{ id: RT, owner: "ann", application: chatApp.id }] },
    token,
  );
  await run(at, token, WriteFile, {
    uri: "resource://notes/guide/deposit.md",
    text: "# Deposit\nThe zephyr deposit is 120 euros.",
  });
  const question = { question: "zephyr deposit" };
  const answer = await run(at, token, Ask, question);
  expect(answer.citations).toHaveLength(1);

  // what anybody may send leaves nothing behind: a name that nobody took, an address that is none
  // (the objects of ann's own fragments aside: one may still start, for the file just written)
  const stored = () =>
    readdirSync(join(home, "data"), { recursive: true })
      .map(String)
      .filter((file) => file.endsWith(".sqlite") && !file.startsWith("chat-FragmentDO/"))
      .sort();
  const before = stored();
  expect(before.some((file) => file.startsWith("chat-ProfileDO/"))).toBe(true);
  for (const [path, subject] of [
    ["sign-in", "nobody-0"],
    ["devices", "nobody-0"],
    ["link/open", "nobody-0"],
  ] as const)
    await expect(
      at.post(`/auth/${path}`, { name: subject, ...(await proof(at, "sign-in", subject)) }),
    ).rejects.toThrow(/401/);
  for (let i = 1; i <= 20; i++)
    for (const [path, more] of [
      ["state", {}],
      ["answer", { yes: false }],
      ["answer", { yes: true }],
    ] as const)
      await expect(
        at.post(`/auth/link/${path}`, { name: `nobody-${i}`, ticket: "x", ...more }),
      ).rejects.toThrow(/410/);
  expect(stored()).toEqual(before);

  // a running server is neither copied nor started twice
  expect(() => server("backup", home, file)).toThrow(/in use/);
  expect(() => server("start", home)).toThrow(/in use/);
  expect(existsSync(file)).toBe(false);
  await at.stop();
  server("backup", home, file);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(() => server("backup", home, file)).toThrow(/exists already/);

  expect(() => server("restore", file, home)).toThrow(/move it away/);
  server("restore", file, copy);
  at = await start(copy);
  const again = await at.post("/auth/sign-in", {
    name: "ann",
    ...(await proof(at, "sign-in", "ann")),
  });
  const same = await run(at, again.token, Ask, question);
  expect(same.citations).toEqual(answer.citations);
  expect(same.text).toEqual(answer.text);
  await at.stop();

  // opened to whoever comes: a visitor gets a name, which the server knows after a restart too, and
  // nothing on its own network
  const settings = join(copy, "settings.env");
  const set = (name: string, value: string) => {
    const now = readFileSync(settings, "utf8");
    writeFileSync(settings, now.replace(new RegExp(`^${name}=.*$`, "m"), `${name}=${value}`));
  };
  set("AUTH_OPEN", "1");
  set("PRIVATE_NETWORK", "1");
  expect(() => server("start", copy)).toThrow(/PRIVATE_NETWORK has to be 0/);
  set("PRIVATE_NETWORK", "0");
  at = await start(copy);
  const visitor = await generatePersonKey();
  const entered = await at.post("/auth/enter", await proof(at, "enroll", ENTER, visitor));
  expect(entered.visitor).toBe(true);
  await at.stop();
  at = await start(copy);
  const { name } = entered;
  const back = { name, ...(await proof(at, "sign-in", name, visitor)) };
  expect(await at.post("/auth/sign-in", back)).toMatchObject({ name, visitor: true });
  await at.stop();

  // another application's installation is refused
  chmodSync(settings, 0o600);
  writeFileSync(settings, readFileSync(settings, "utf8").replace("=chat\n", "=notes\n"));
  expect(() => server("start", copy)).toThrow(/installation of "notes"/);
});
