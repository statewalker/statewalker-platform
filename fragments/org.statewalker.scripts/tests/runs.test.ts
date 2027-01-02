// A project's scripts, built and run through the fragment's commands inside workerd, where the
// Worker Loader is the host's own (statewalker/statewalker-root#1147).

import { testHost } from "@statewalker/core.host.node/testing";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test, vi } from "vitest";
import { ID } from "../src/api.js";
import { AgentWrites, SITE, start } from "./app.js";

// the archive's server part would need esbuild's WASM of its own
const inWorkerd = test.runIf(testHost === "workerd");

const until = async <T>(read: () => Promise<T | undefined | false>): Promise<T> => {
  for (let i = 0; i < 200; i++) {
    const value = await read();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("timed out");
};

inWorkerd("a script runs with the input given: its answer, its log, its version", async () => {
  const { make, on } = await start({
    "hello.ts": `import { shout } from "./lib/shout.ts";
export default async (input: { name: string }) => {
  console.log("hello", input);
  return shout(input.name);
};
`,
    "lib/shout.ts": "export const shout = (s: string) => s.toUpperCase() + '!';\n",
    "hello.test.ts": "export default 1;\n",
    "notes.md": "# notes\n",
  });
  expect(await make()).toEqual([]);
  const listed = await on.listScripts({});
  expect(listed).toMatchObject({ name: "tools", host: "on", scripts: [{ file: "hello.ts" }] });
  expect(listed.scripts).toHaveLength(1);
  const run = await on.runScript({ file: "hello.ts", input: { name: "ada" } });
  expect(run).toMatchObject({
    file: "hello.ts",
    version: listed.version,
    state: "ok",
    by: "alice",
    input: '{"name":"ada"}',
    answer: '"ADA!"',
    log: [{ level: "info", text: 'hello {"name":"ada"}' }],
    dropped: 0,
  });
  expect((await on.listScripts({})).scripts[0]?.last?.id).toBe(run.id);
});

inWorkerd(
  "a script uses a package of the npm registry, in the version package.json asks for",
  async () => {
    const { make, on } = await start({
      "package.json": JSON.stringify({ name: "tools", dependencies: { ms: "2.1.2" } }),
      "wait.ts": 'import ms from "ms";\nexport default (input: string) => ms(input);\n',
    });
    expect(await make()).toEqual([]);
    expect(await on.runScript({ file: "wait.ts", input: "2 days" })).toMatchObject({
      state: "ok",
      answer: "172800000",
    });
  },
);

inWorkerd("a script that does not build leaves the last good version in use", async () => {
  const { write, make, on } = await start({ "a.ts": "export default () => 1;\n" });
  await make();
  const { version } = await on.listScripts({});
  await write("a.ts", "export default () => {\n  return 2 +;\n};\n");
  expect(await make()).toMatchObject([{ path: "a.ts", line: 2, severity: "error" }]);
  expect((await on.listScripts({})).version).toBe(version);
  expect(await on.runScript({ file: "a.ts" })).toMatchObject({ version, answer: "1" });
  await write("a.ts", "export default () => 3;\n");
  expect(await make()).toEqual([]);
  expect(await on.runScript({ file: "a.ts" })).toMatchObject({ answer: "3" });
});

inWorkerd("an error is told at its place in the source", async () => {
  const { make, on } = await start({
    "fails.ts": `import { check } from "./lib/check.ts";
interface Input {
  n: number;
}
export default async (input: Input) => {
  console.error("before");
  check(input.n);
};
`,
    "lib/check.ts": `// throws
export function check(n: number): void {
  if (n > 1) throw new TypeError("too many: " + n);
}
`,
  });
  await make();
  const run = await on.runScript({ file: "fails.ts", input: { n: 2 } });
  expect(run).toMatchObject({
    state: "failed",
    error: { message: "TypeError: too many: 2", path: "lib/check.ts", line: 3 },
    log: [{ level: "error", text: "before" }],
  });
  expect(run.error?.stack).toMatch(/at check \(lib\/check\.ts:3:\d+\)\nat .*fails\.ts:7:\d+/);
});

inWorkerd("a run over its time fails", async () => {
  const { make, on } = await start(
    {
      "slow.ts":
        "export default async () => { while (true) await new Promise((r) => setTimeout(r, 20)); };\n",
    },
    { settings: { [`${ID}/seconds`]: "2" } },
  );
  await make();
  expect(await on.runScript({ file: "slow.ts" })).toMatchObject({
    state: "failed",
    error: { message: "It took more than 2 s, the most a run may take" },
  });
});

inWorkerd("a loop without end fails by its steps, and others go on", async () => {
  const { make, on } = await start({
    "loop.ts": "export default () => { while (true) {} };\n",
    "ok.ts": "export default () => 'ok';\n",
  });
  await make();
  const loop = await on.runScript({ file: "loop.ts" });
  expect(loop).toMatchObject({ state: "failed", error: { path: "loop.ts", line: 1 } });
  expect(loop.error?.message).toMatch(/too long without a pause/);
  // the same Worker, its steps counted anew
  expect(await on.runScript({ file: "ok.ts" })).toMatchObject({ answer: '"ok"' });
});

// (its network is checked on the hosts, tests/hosts: here it is the test runner's)
inWorkerd("a script reaches no variable and no binding of the host", async () => {
  const { make, on } = await start({
    "look.ts": `import { env } from "cloudflare:workers";
export default () => ({ env: Object.keys(env), process: Object.keys(process.env) });
`,
  });
  await make();
  expect(await on.runScript({ file: "look.ts" })).toMatchObject({
    answer: '{"env":[],"process":[]}',
  });
});

inWorkerd("two runs at once keep their logs apart; one is stopped, the other ends", async () => {
  const { make, on } = await start({
    "tick.ts": `export default async (n: number) => {
  for (let i = 0; i < n; i++) {
    console.log("tick " + n);
    await new Promise((r) => setTimeout(r, 20));
  }
};
`,
  });
  await make();
  const long = on.runScript({ file: "tick.ts", input: 100000 });
  const short = await on.runScript({ file: "tick.ts", input: 3 });
  expect(short.log.map((l) => l.text)).toEqual(["tick 3", "tick 3", "tick 3"]);
  const { runs } = await on.listRuns({});
  const { id } = runs.find((r) => r.state === "running") ?? { id: "" };
  await until(async () => (await on.readRun({ run: id })).log.length > 2);
  expect(await on.stopRun({ run: id })).toMatchObject({ state: "stopped" });
  const stopped = await long;
  expect(stopped).toMatchObject({ id, state: "stopped" });
  expect(new Set(stopped.log.map((l) => l.text))).toEqual(new Set(["tick 100000"]));
});

inWorkerd("the log keeps its first lines and counts the others", async () => {
  const { make, on } = await start({
    "chat.ts": "export default () => { for (let i = 0; i < 1200; i++) console.log(i); };\n",
  });
  await make();
  const run = await on.runScript({ file: "chat.ts" });
  expect(run).toMatchObject({ state: "ok", dropped: 200 });
  expect(run.log).toHaveLength(1000);
});

inWorkerd("more than a message holds is written at once, and the run ends", async () => {
  const { make, on } = await start({
    "flood.ts": `const row = "x".repeat(5000);
export default () => { for (let i = 0; i < 20_000; i++) console.log(row); return "done"; };
`,
  });
  await make();
  const run = await on.runScript({ file: "flood.ts" });
  expect(run).toMatchObject({ state: "ok", answer: '"done"', dropped: 19_000 });
  expect(run.log).toHaveLength(1000);
});

inWorkerd("the longest log fits in a message, whatever its lines hold", async () => {
  const { make, on } = await start(
    {
      "wide.ts": `const row = "\u4e16".repeat(4000);
export default () => { for (let i = 0; i < 5000; i++) console.log(row); };
`,
    },
    { settings: { [`${ID}/lines`]: "5000" } },
  );
  await make();
  const run = await on.runScript({ file: "wide.ts" });
  expect(run).toMatchObject({ state: "ok", dropped: 3750 });
  expect(run.log).toHaveLength(1250);
});

inWorkerd("an error too long is kept short, with its place", async () => {
  const { make, on } = await start({
    "body.ts": `export default () => {
  throw new Error("<html>" + "x".repeat(5_000_000));
};
`,
  });
  await make();
  const { error } = await on.runScript({ file: "body.ts" });
  expect(error).toMatchObject({ path: "body.ts", line: 2 });
  expect(error?.message).toMatch(/^<html>x+…$/);
  expect(error?.message.length).toBeLessThan(5000);
});

inWorkerd("removed with its data and added again, it runs", async () => {
  const { app, make, on } = await start({ "a.ts": "export default () => 1;\n" });
  await make();
  await on.runScript({ file: "a.ts" });
  await app.call("remove", ID, { deleteData: true });
  await app.call("install", ID);
  expect((await on.listRuns({})).runs).toEqual([]);
  await make();
  expect(await on.runScript({ file: "a.ts" })).toMatchObject({ state: "ok", answer: "1" });
});

inWorkerd("the length of a log and how long runs are kept are settings", async () => {
  const { app, make, on } = await start(
    { "log.ts": "export default () => { for (let i = 0; i < 300; i++) console.log(i); };\n" },
    { settings: { [`${ID}/lines`]: "200", [`${ID}/days`]: "3" } },
  );
  await make();
  const run = await on.runScript({ file: "log.ts" });
  expect(run).toMatchObject({ state: "ok", dropped: 100 });
  expect(run.log).toHaveLength(200);
  const DAY = 24 * 60 * 60 * 1000;
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 4 * DAY });
  try {
    await app.run(SetSetting, { key: `${ID}/days`, value: "10", scope: "workspace" });
    await on.runScript({ file: "log.ts" });
    expect((await on.listRuns({})).runs).toHaveLength(2);
    await app.run(SetSetting, { key: `${ID}/days`, value: "3", scope: "workspace" });
    await on.runScript({ file: "log.ts" });
    expect((await on.listRuns({})).runs).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});

inWorkerd("a script runs as its file is now, whether or not it was built yet", async () => {
  const { write, on } = await start({ "a.ts": "export default () => 1;\n" });
  expect(await on.runScript({ file: "a.ts" })).toMatchObject({ state: "ok", answer: "1" });
  await write("a.ts", "export default () => 2;\n");
  await write("b.ts", "export default () => 'new';\n");
  const run = await on.runScript({ file: "a.ts" });
  expect(run).toMatchObject({ state: "ok", answer: "2" });
  expect(run).not.toHaveProperty("outdated");
  expect(await on.runScript({ file: "b.ts" })).toMatchObject({ answer: '"new"' });
  // what does not build: the last version that did, and the answer says so
  await write("a.ts", "export default () => {;\n");
  expect(await on.runScript({ file: "a.ts" })).toMatchObject({ answer: "2", outdated: true });
});

inWorkerd("a script that an agent's own tool has just written runs (#996)", async () => {
  const { app, make, on } = await start({});
  // built before it, as the trial of statewalker/statewalker-root#1231 had it
  await make();
  await app.run(AgentWrites, { path: "best.ts", text: "export default () => 1;\n" });
  expect(await on.runScript({ project: "tools", file: "best.ts" })).toMatchObject({ answer: "1" });
  await app.run(AgentWrites, { path: "best.ts", text: "export default () => 2;\n" });
  expect(await on.runScript({ project: "tools", file: "best.ts" })).toMatchObject({ answer: "2" });
});

inWorkerd("who may run, and what is refused", async () => {
  const { app, make, on } = await start({ "a.ts": "export default () => 1;\n" });
  // the version put in use by hand is never built for a run
  await on.setDeploy({ deploy: "hand" });
  await expect(on.runScript({ file: "a.ts" })).rejects.toMatchObject({ code: "not-built" });
  await on.setDeploy({ deploy: "save" });
  await make();
  await expect(on.runScript({ file: "b.ts" })).rejects.toMatchObject({ code: "no-script" });
  // a path from the storage's root is no script's, and the answer says from where it starts
  await expect(on.runScript({ file: "/tools/a.ts" })).rejects.toMatchObject({
    code: "no-script",
    message: expect.stringContaining("its path from the project's folder"),
  });
  await expect(on.runScript({ project: "none", file: "a.ts" })).rejects.toMatchObject({
    code: "not-found",
  });
  await expect(on.readRun({ run: "none" })).rejects.toMatchObject({ code: "no-run" });
  await app.call("share", "carol", "viewer");
  await expect(app.runAs("carol", `${ID}/run`, { file: "a.ts" })).rejects.toMatchObject({
    status: 403,
  });
  const run = await on.runScript({ file: "a.ts" });
  expect(await app.runAs("carol", `${ID}/runs`)).toMatchObject({ runs: [{ id: run.id }] });
  // a script hidden from her, and its runs
  await app.call("setRules", [{ path: `${SITE}/a.ts`, mode: "hidden", role: "viewer" }]);
  expect(await app.runAs("carol", `${ID}/runs`)).toEqual({ runs: [] });
  expect(await app.runAs("carol", `${ID}/list`)).toMatchObject({ scripts: [] });
  await expect(app.runAs("carol", `${ID}/read-run`, { run: run.id })).rejects.toMatchObject({
    code: "no-run",
  });
});
