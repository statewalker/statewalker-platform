// What a project's scripts may do of the platform, and their variables, inside workerd
// (statewalker/statewalker-root#1152): each refusal; who changes the grant; a secret of the vault,
// told nowhere.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { instanceName } from "@statewalker/core.sdk";
import { asAgent, withConnections, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { ListProblems } from "@statewalker/fragment.build/api";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { ID, ShowAccess } from "../src/api.js";
import { projectKey } from "../src/scripts.js";
import { AskShop, answer, KEY, SECRET, SITE, start, TELLS, undo, vaultPage } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

/** Does what its input says, in turn: `[["read", "a.md"], …]`; the answers, or why not. */
const DO = `export default async (all, { files, call }) => {
  const done = [];
  for (const [what, ...args] of all)
    try {
      const it = await (what === "call" ? call(...args) : files[what](...args));
      done.push(it instanceof Response ? await it.text() : it ?? null);
    } catch (e) {
      done.push("no: " + e.message);
    }
  return done;
};
`;

async function doing(sources: Record<string, string> = {}) {
  const its = await start({ "do.ts": DO, ...sources });
  expect(await its.make()).toEqual([]);
  const run = (...all: unknown[][]) => its.on.runScript({ file: "do.ts", input: all });
  const did = async (...all: unknown[][]) => JSON.parse((await run(...all)).answer ?? "null");
  return { ...its, run, did };
}

inWorkerd("without a grant: it reads the project's files, and does nothing else", async () => {
  const { app, write, did, run } = await doing({ "docs/a.md": "# A", "docs/.hidden": "x" });
  await write(".git/config", "[core]");
  await app.run(WriteFile, { uri: "resource://w/other.md", text: "other" });
  expect(await did(["read", "docs/a.md"], ["read", "/docs/a.md"], ["read", "none.md"])).toEqual([
    "# A",
    "# A",
    null,
  ]);
  expect(await did(["read", "docs"], ["list", "docs"], ["list"])).toEqual([
    null,
    [{ name: "a.md", path: "docs/a.md", folder: false, size: 3 }],
    [
      { name: "do.ts", path: "do.ts", folder: false, size: DO.length },
      { name: "docs", path: "docs", folder: true },
    ],
  ]);
  const closed = [".git/config", ".project/manifest.json", "docs/.hidden", "./.git/config"];
  for (const path of closed)
    for (const what of ["read", "list", "delete"])
      expect(await did([what, path]), path).toEqual([expect.stringMatching(/^no: .*closed to/)]);
  for (const path of ["../other.md", "docs/../../other.md", "docs\\..\\..\\other.md"])
    expect(await did(["read", path])).toEqual([expect.stringMatching(/^no: .*no path in the/)]);
  // an encoded name is a name
  expect(await did(["read", "%2e%2e/other.md"], ["read", "%2egit/config"])).toEqual([null, null]);
  const acted = await run(
    ["write", "out.md", "x"],
    ["delete", "docs/a.md"],
    ["call", ListProblems.id],
  );
  expect(JSON.parse(acted.answer ?? "")).toEqual([
    expect.stringMatching(/^no: .*an administrator grants/),
    expect.stringMatching(/^no: .*an administrator grants/),
    expect.stringMatching(/^no: The command ".*" is not granted/),
  ]);
  // the run's log has what it tried
  expect(acted.log.map((l) => [l.level, l.text.slice(0, 8)])).toEqual(
    Array(3).fill(["act", "Refused:"]),
  );
  expect(await app.run(ReadFile, { uri: `${SITE}/docs/a.md` })).toMatchObject({ text: "# A" });
});

inWorkerd("a file closed to scripts is not bundled into one either", async () => {
  const { make, write } = await start({
    ".cfg/s.json": '{"dot":1}',
    "a.ts": 'import m from "./.project/manifest.json";\nexport default () => m;\n',
    "b.ts": "export default () => 1;\n",
  });
  const refused = (path: string, file: string) =>
    expect.objectContaining({
      path: file,
      message: `"${path}" is closed to scripts, as is every name that begins with a dot`,
    });
  expect(await make()).toEqual([refused(".project/manifest.json", "a.ts")]);
  await write("a.ts", 'export default () => import("./lib/c.ts");\n');
  await write("lib/c.ts", 'export { default } from "../.cfg/s.json";\n');
  expect(await make()).toEqual([refused(".cfg/s.json", "lib/c.ts")]);
  await write("lib/c.ts", "export default 1;\n");
  expect(await make()).toEqual([]);
});

inWorkerd("with one: the folder and the commands it names; the run tells what it did", async () => {
  const { app, on, did, run } = await doing({ "docs/a.md": "# A" });
  const { offered } = await on.readGrant({});
  expect(offered.map((c) => c.id)).toContain(ListProblems.id);
  expect(offered.filter((c) => /^system\.|scripts\//.test(c.id))).toEqual([]);
  expect(await on.setGrant({ folder: "/out/", commands: [ListProblems.id] })).toEqual({
    grant: { folder: "out", commands: [ListProblems.id] },
  });
  const ran = await run(
    ["write", "out/x/n.md", "é"],
    ["write", "outside.md", "x"],
    ["write", "out", "x"],
    ["write", "out/.env", "x"],
    ["call", ListProblems.id, { project: "tools" }],
    ["call", WriteFile.id, { uri: `${SITE}/b.md`, text: "x" }],
  );
  expect(JSON.parse(ran.answer ?? "")).toEqual([
    null,
    'no: "outside.md" can\'t be written: the scripts of this project write in "out" alone',
    expect.stringMatching(/^no: .*alone/),
    expect.stringMatching(/^no: .*closed to scripts/),
    expect.objectContaining({ problems: [] }),
    expect.stringMatching(/^no: .*not granted/),
  ]);
  expect(ran.log.map((l) => l.text).slice(0, 2)).toEqual([
    "Wrote out/x/n.md",
    expect.stringMatching(/^Refused: "outside.md"/),
  ]);
  expect(ran.log.map((l) => l.text)).toContain(`Ran ${ListProblems.id}`);
  expect(await app.run(ReadFile, { uri: `${SITE}/out/x/n.md` })).toMatchObject({ text: "é" });
  expect(await did(["delete", "out/x/n.md"], ["delete", "out/x/n.md"])).toEqual([true, false]);
  await on.setGrant({ folder: "/" });
  expect(await did(["write", "b.md", "x"], ["call", ListProblems.id])).toEqual([
    null,
    expect.stringMatching(/not granted/),
  ]);
  // taken back
  await on.setGrant({});
  expect(await did(["write", "b.md", "x"])).toEqual([expect.stringMatching(/^no:/)]);
});

inWorkerd("only an administrator changes the grant, and never an agent", async () => {
  const { app, on, did } = await doing({ "docs/a.md": "# A", "docs/b.md": "# B" });
  await app.call("share", "bob", "editor");
  await expect(app.runAs("bob", `${ID}/set-grant`, { folder: "/" })).rejects.toMatchObject({
    status: 403,
  });
  const alice = await app.host.login("alice");
  const as = (token: string, command: string, input: object) =>
    app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: app.runtime, args: [`${ID}/${command}`, input] }),
      }),
    );
  expect((await as(alice, "set-grant", {})).status).toBe(200);
  const agent = asAgent(alice, "assistant");
  for (const [command, input] of [
    ["set-grant", { folder: "/" }],
    ["set-variable", { name: "A", value: "1" }],
    ["remove-variable", { name: "A" }],
  ] as const)
    expect((await as(agent, command, input)).status).toBe(403);
  expect((await on.readGrant({})).grant).toEqual({ commands: [] });
  for (const id of [WriteFile.id, `${ID}/run`, "org.statewalker.sandbox/set-grant", "none/none"])
    await expect(on.setGrant({ commands: [id] })).rejects.toMatchObject({ code: "not-offered" });
  for (const folder of ["../w2", ".git", "docs/..", "", "."])
    await expect(on.setGrant({ folder })).rejects.toMatchObject({ code: "bad-folder" });
  // what is hidden from a member of the project is not shown through a script
  await app.call("setRules", [{ path: `${SITE}/docs/b.md`, mode: "hidden", user: "bob" }]);
  expect(await did(["read", "docs/b.md"], ["read", "docs/a.md"], ["list", "docs"])).toEqual([
    'no: "docs/b.md" is hidden from some members of the project',
    "# A",
    [expect.objectContaining({ name: "a.md" })],
  ]);
});

inWorkerd("a script that an agent runs has the connections of its conversation alone", async () => {
  const { app, on, did } = await doing();
  await on.setGrant({ commands: [AskShop.id] });
  const ask = ["call", AskShop.id, {}];
  expect(await did(ask)).toEqual([{ open: true }]);
  const agent = asAgent((await app.host.login("alice")) as string, "assistant");
  const ran = async (connections: string[]) => {
    const res = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${withConnections(agent, connections)}` },
        body: JSON.stringify({
          name: app.runtime,
          args: [`${ID}/run`, { file: "do.ts", input: [ask] }],
        }),
      }),
    );
    return JSON.parse(((await res.json()) as { value: { answer: string } }).value.answer);
  };
  expect(await ran(["shop"])).toEqual([{ open: true }]);
  expect(await ran([])).toEqual([expect.stringMatching(/^no: .*not given the connection shop/)]);
});

inWorkerd("a script that an agent runs reaches no file that its agent is held from", async () => {
  const { app, on } = await doing({
    "do.ts": DO.replace("{ files, call }", "{ files, call, sources }").replace(
      "files[what](",
      '(what === "pay" ? sources.pay : files)[what === "pay" ? "read" : what](',
    ),
  });
  await app.run(WriteFile, { uri: "resource://w/hr/pay/a.txt", text: "SALARY" });
  await app.run(WriteFile, { uri: "resource://w/hr/plan.txt", text: "PLAN" });
  const named = '{ "name": "Payroll" }';
  await app.run(WriteFile, { uri: "resource://w/hr/.project/manifest.json", text: named });
  await on.setSource({ name: "pay", kind: "folder", address: "resource://w/hr" });
  await on.setGrant({ commands: [ListProblems.id] });
  const problems = (project: string) => ["call", ListProblems.id, { project }];
  const input = [
    ["pay", "pay/a.txt"],
    ["pay", "plan.txt"],
    problems("resource://w/hr"),
    problems("Payroll"),
    problems("tools"),
  ];
  const agent = asAgent((await app.host.login("alice")) as string, "assistant");
  const ran = async (token: string) => {
    const res = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: app.runtime, args: [`${ID}/run`, { file: "do.ts", input }] }),
      }),
    );
    return JSON.parse(((await res.json()) as { value: { answer: string } }).value.answer);
  };
  const [pay, plan, , , tools] = await ran(agent);
  expect([pay, plan]).toEqual(["SALARY", "PLAN"]);
  const refused = expect.stringMatching(/^no: .*may not reach resource:\/\/w\/hr/);
  expect(await ran(withinFiles(agent, ["**", "!w/hr/pay"]))).toEqual([
    refused,
    "PLAN",
    refused,
    refused,
    tools,
  ]);
});

inWorkerd("variables: a secret is told nowhere, and given to who names it", async () => {
  const { app, on } = await doing({
    "tells.ts": TELLS,
    "lib/key.ts": KEY,
    "other.ts": 'export default (_, { vars }) => vars[["API", "KEY"].join("_")];\n',
  });
  await on.setVariable({ name: "LANG", value: "fr" });
  await expect(
    on.setVariable({ name: "API_KEY", value: SECRET, secret: true }),
  ).rejects.toMatchObject({ code: "still-locked", message: expect.stringMatching(/unlock it/) });
  const page = await vaultPage(app);
  expect(await on.setVariable({ name: "API_KEY", value: SECRET, secret: true })).toEqual({
    name: "API_KEY",
    secret: true,
  });
  expect(await on.listVariables({})).toEqual({
    variables: [
      { name: "API_KEY", secret: true },
      { name: "LANG", secret: false, value: "fr" },
    ],
  });
  const ran = await on.runScript({ file: "tells.ts" });
  expect(JSON.parse(ran.answer ?? "")).toEqual({
    secret: "•••",
    n: SECRET.length,
    lang: "fr",
    none: null,
  });
  expect(ran.log[0]?.text).toBe('the key ••• {"secret":"•••"}');
  const thrown = await on.runScript({ file: "tells.ts", input: "throw" });
  expect(thrown.error?.message).toBe("bad •••");
  const named = await on.runScript({ file: "tells.ts", input: "name" });
  expect(named.answer).toContain("•••");
  // a script that does not name it does not get it
  expect((await on.runScript({ file: "other.ts" })).error?.message).toMatch(
    /given only to a script/,
  );
  // the instance, the runtime and the project have a reference at most
  const key = await projectKey(SITE);
  for (const [kind, name] of [
    ["fragment", instanceName(app.runtime, ID, key)],
    ["runtime", app.runtime],
  ] as const) {
    const dump = JSON.stringify(await app.host.api(kind, name, "dump"));
    expect(dump, kind).toContain("LANG".slice(0, kind === "fragment" ? 4 : 0));
    expect(dump, kind).not.toContain("s3cr3t");
  }
  // the secret is the owner's to change
  await app.call("share", "bob", "editor");
  for (const input of [
    { name: "API_KEY", value: "x" },
    { name: "API_KEY", value: "x", secret: false },
    { name: "MINE", value: "x", secret: true },
  ])
    await expect(app.runAs("bob", `${ID}/set-variable`, input)).rejects.toMatchObject({
      status: 403,
    });
  await app.runAs("bob", `${ID}/set-variable`, { name: "LANG", value: "de" });
  await expect(on.setVariable({ name: "lang", value: "x" })).rejects.toThrow();
  // it can't be read back: a question first, which nobody is here to answer
  await expect(on.removeVariable({ name: "API_KEY" })).rejects.toMatchObject({ code: "internal" });
  await on.removeVariable({ name: "API_KEY", confirm: false });
  expect((await on.listVariables({})).variables).toHaveLength(1);
  await expect(on.removeVariable({ name: "API_KEY" })).rejects.toMatchObject({
    code: "no-variable",
  });
  page.close();
});

inWorkerd("the view: a member sets variables, an administrator the grant", async () => {
  const { app, on } = await doing();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowAccess);
  await tab.until(() => tab.model(surfaceId)?.grants);
  expect(tab.model(surfaceId)).toMatchObject({ grants: true, folder: "", commands: [] });
  await tab.act(surfaceId, "set", { name: "LANG", value: "fr", secret: false });
  await tab.act(surfaceId, "grant", { folder: "out", commands: [ListProblems.id] });
  expect(tab.model(surfaceId)).toMatchObject({
    error: "",
    variables: [{ name: "LANG", value: "fr" }],
    folder: "out",
    commands: [ListProblems.id],
    ai: { says: expect.stringMatching(/does not ask for it/) },
  });
  await tab.act(surfaceId, "grant", { commands: [], ai: { tokens: 5000, visitor: 100 } });
  expect(tab.model(surfaceId)).toMatchObject({ error: "", ai: { tokens: 5000, visitor: 100 } });
  await tab.act(surfaceId, "grant", { folder: "../x", commands: [] });
  expect(tab.model(surfaceId).error).toMatch(/no path in the project/);
  await app.run(ShowWorkbench);
  const gone = tab.act(surfaceId, "remove", { name: "LANG" });
  await answer(tab, "alice", "Remove the variable LANG?");
  await gone;
  expect((await on.listVariables({})).variables).toEqual([]);
  await undo(tab, "alice", "Variable removed: LANG");
  await expect
    .poll(async () => (await on.listVariables({})).variables)
    .toEqual([{ name: "LANG", secret: false, value: "fr" }]);
});
