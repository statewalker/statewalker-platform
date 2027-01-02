// The data files that scripts make, inside workerd (statewalker/statewalker-root#1162): asked as a
// page of the preview asks, through the edge.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { childUri, instanceName } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { ListProblems } from "@statewalker/fragment.build/api";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import { askPage } from "@statewalker/fragment.preview/pages";
import { afterEach, expect, test, vi } from "vitest";
import { ID } from "../src/api.js";
import { clashes, madeBy } from "../src/loaders.js";
import { askMade } from "../src/made.js";
import { projectKey } from "../src/scripts.js";
import { ReadMade, SITE, start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

afterEach(() => {
  vi.useRealTimers();
});

test("which scripts make a data file, by their names", () => {
  expect(madeBy("data/weather.json.ts")).toBe("data/weather.json");
  expect(madeBy("map.png.js")).toBe("map.png");
  expect(madeBy("a.b/c d.csv.mts")).toBe("a.b/c d.csv");
  for (const other of [
    "main.ts",
    "app.module.ts",
    "json.ts",
    "data/.json.ts",
    "a.json",
    "x.constructor.ts",
  ])
    expect(madeBy(other)).toBeUndefined();
});

test("one file made twice, and one that is there", async () => {
  const there = async (path: string) => path === "b.csv";
  expect(await clashes(["a.json.js", "a.json.ts", "b.csv.ts", "c.ts"], there)).toEqual([
    { path: "a.json.ts", message: expect.stringContaining("a.json.js makes a.json too") },
    { path: "b.csv.ts", message: expect.stringContaining("b.csv is a file of the project") },
  ]);
});

/** A project of `sources`, and what a page of it is answered. */
async function site(sources: Record<string, string>) {
  const its = await start(sources);
  const problems = await its.make();
  // changes of files are told to the scripts a moment later, those of the files just written too: data
  // made before that would be made again
  await new Promise((done) => setTimeout(done, 500));
  const { app, on } = its;
  const asking = async (user = "alice", extension = "ts") => {
    const token = await app.host.login(user);
    return async (path: string, init?: RequestInit) => {
      const answer = await askPage(
        (to, { method, headers, body }) =>
          app.host.fetch(
            new Request(`http://local/runtimes/${app.runtime}/fragments/${ID}/${to}`, {
              method,
              headers: { ...headers, authorization: `Bearer ${token}` },
              body: body as BodyInit,
            }),
          ),
        { project: SITE, file: childUri(SITE, `${path}.${extension}`) },
        new Request(`http://ps-x.localhost/${path}`, init),
      );
      return {
        status: answer.status,
        text: await answer.text(),
        type: answer.headers.get("content-type"),
        state: answer.headers.get("x-data"),
        at: answer.headers.get("last-modified"),
      };
    };
  };
  const failing = async () =>
    (await app.run(ListProblems, { project: "tools" })).problems.map(
      (p: { path: string; message: string }) => [p.path, p.message],
    );
  return {
    ...its,
    problems,
    asking,
    read: await asking(),
    failing,
    runs: async () => (await on.listRuns({})).runs,
  };
}

const COUNTS = `export default async ({ lastRunAt }, { sql }) => {
  await sql("create table if not exists n (n)");
  await sql("insert into n values (1)");
  const [{ n }] = await sql("select count(*) as n from n");
  return { n, first: lastRunAt === null };
};
`;

inWorkerd("the data is made when it is asked for the first time, then kept", async () => {
  const { read, runs, on, problems } = await site({ "data/weather.json.ts": COUNTS });
  expect(problems).toEqual([]);
  expect(await runs()).toEqual([]);
  // asked twice at once, made once
  const [a, b] = await Promise.all([read("data/weather.json"), read("data/weather.json")]);
  expect(a).toEqual({ ...b, status: 200, type: "application/json", state: "ok" });
  expect(JSON.parse(a?.text ?? "")).toEqual({ n: 1, first: true });
  expect(Date.now() - Date.parse(a?.at ?? "")).toBeLessThan(60_000);
  expect(await read("data/weather.json")).toEqual(a);
  expect(await runs()).toMatchObject([{ file: "data/weather.json.ts", state: "ok", by: "alice" }]);
  // on demand
  await on.runScript({ file: "data/weather.json.ts" });
  expect(JSON.parse((await read("data/weather.json")).text)).toEqual({ n: 2, first: false });
  expect((await on.listScripts({})).scripts).toMatchObject([
    { makes: { path: "data/weather.json", bytes: 21, failed: false } },
  ]);
  // other scripts read it as a blob
  expect((await on.listData({})).blobs).toMatchObject([{ key: "made/data/weather.json" }]);
  expect((await read("data/weather.json", { method: "POST", body: "x" })).status).toBe(405);
});

inWorkerd("a project that was never built says so, and whoever asks can build it", async () => {
  const { app, make } = await start({ "w.json.ts": "export default () => 1;\n" });
  const token = await app.host.login("alice");
  const ask = () =>
    askMade(
      (fragment, to, { method, headers, body } = {}) =>
        app.host.fetch(
          new Request(`http://local/runtimes/${app.runtime}/fragments/${fragment}/${to}`, {
            method,
            headers: { ...headers, authorization: `Bearer ${token}` },
            body: body as BodyInit,
          }),
        ),
      { project: SITE, file: "w.json.ts" },
    );
  expect(await ask()).toEqual({ refused: expect.stringContaining("built"), why: "not-built" });
  await make();
  expect(await ask()).toMatchObject({ bytes: new TextEncoder().encode("1") });
});

inWorkerd("texts, bytes and answers of the network are the file as they are", async () => {
  const { read } = await site({
    "a.csv.ts": `export default () => "a,b\\n1,é\\n";`,
    "b.png.ts": "export default () => new Uint8Array([137, 80]);",
    "c.svg.ts": `export default () => new Response("<svg/>", { headers: { "content-type": "text/plain" } });`,
    "long.txt.ts": `export default () => "x".repeat(1_000_000);`,
    "none.json.ts": "export default () => undefined;",
    "gone.json.ts": "export default () => new Response('no', { status: 503 });",
  });
  expect(await read("a.csv")).toMatchObject({
    text: "a,b\n1,é\n",
    type: "text/csv; charset=utf-8",
  });
  expect(await read("b.png")).toMatchObject({ status: 200, type: "image/png" });
  expect(await read("c.svg")).toMatchObject({ text: "<svg/>", type: "image/svg+xml" });
  expect((await read("long.txt")).text.length).toBe(1_000_000);
  expect(await read("none.json")).toMatchObject({
    status: 500,
    text: expect.stringContaining("answered nothing"),
  });
  expect((await read("gone.json")).text).toContain("status 503");
});

inWorkerd("the data is made again once a file that its script read has changed", async () => {
  const its = await site({
    "data/t.csv": "-33",
    "data/m.json.ts": `export default async (_, { files }) => ({
  t: await (await files.read("data/t.csv")).text(),
  all: (await files.list("notes")).length,
});
`,
    "notes/a.txt": "a",
  });
  const { read, write, runs } = its;
  const now = async () => JSON.parse((await read("data/m.json")).text);
  expect(await now()).toEqual({ t: "-33", all: 1 });
  await write("other.txt", "x");
  await new Promise((done) => setTimeout(done, 500));
  expect(await now()).toEqual({ t: "-33", all: 1 });
  expect(await runs()).toHaveLength(1);
  await write("data/t.csv", "-44");
  await vi.waitFor(async () => expect(await now()).toEqual({ t: "-44", all: 1 }), WAIT);
  // a new file of a folder it listed
  await write("notes/b.txt", "b");
  await vi.waitFor(async () => expect(await now()).toEqual({ t: "-44", all: 2 }), WAIT);
  expect(await runs()).toHaveLength(3);
});
const WAIT = { timeout: 10_000, interval: 200 };

inWorkerd("what a script writes itself, in a folder it lists, makes nothing old", async () => {
  const { read, write, runs, on } = await site({
    "data/m.json.ts": `export default async (_, { files }) => {
  await files.write("out/summary.txt", "same");
  return (await files.list("out")).length;
};
`,
  });
  await on.setGrant({ folder: "/" });
  for (let n = 0; n < 3; n++) {
    expect((await read("data/m.json")).text).toBe("1");
    await new Promise((done) => setTimeout(done, 500));
  }
  expect(await runs()).toHaveLength(1);
  // another file of that folder does
  await write("out/other.txt", "x");
  await vi.waitFor(async () => expect((await read("data/m.json")).text).toBe("2"), WAIT);
});

inWorkerd("the open page is another one once a file its data is made of changed", async () => {
  const its = await site({
    "data/t.csv": "-33",
    "data/m.json.ts": `export default async (_, { files }) => (await files.read("data/t.csv")).text();
`,
    "data/log.json.ts": `export default async (_, { files }) => {
  await files.write("data/log.txt", String(Date.now()));
  return 1;
};
`,
    "data/logged.json.ts": `export default async (_, { files }) => (await files.list("data")).length;
`,
  });
  const { app, on, read, write } = its;
  await on.setGrant({ folder: "/" });
  const { surfaceId } = await app.run(ShowPreview, { project: "tools" });
  const tab = new Subscriber("page", await app.connect());
  await tab.until(() => tab.model(surfaceId)?.page?.version);
  await read("data/m.json");
  await read("data/logged.json");
  const builds = async () => {
    await tab.act(surfaceId, "builds", {});
    return tab.model(surfaceId).page.version as string;
  };
  const before = await builds();
  // a script's own writes load no page again: one that writes at each request would for ever
  expect((await read("data/log.json")).text).toBe("1");
  await new Promise((done) => setTimeout(done, 600));
  expect(await builds()).toBe(before);
  await write("data/t.csv", "-44");
  await vi.waitFor(async () => expect(await builds()).not.toBe(before), WAIT);
  const after = await builds();
  expect((await read("data/m.json")).text).toBe("-44");
  // made again, it is the same page
  await new Promise((done) => setTimeout(done, 600));
  expect(await builds()).toBe(after);
});

inWorkerd("a failure keeps the last good data and is a problem; new code runs again", async () => {
  const its = await site({
    "w.json.ts": "export default () => 1;\n",
    "b.ts": "export default 1;\n",
  });
  const { read, write, make, failing, runs } = its;
  const good = await read("w.json");
  expect(good.text).toBe("1");
  // the code of another script is no reason
  await write("b.ts", "export default 2;\n");
  await make();
  await read("w.json");
  expect(await runs()).toHaveLength(1);
  await write("w.json.ts", "export default () => {\n  throw new Error('no wind');\n};\n");
  await make();
  expect(await read("w.json")).toEqual({ ...good, state: "failed" });
  expect(await failing()).toEqual([["w.json.ts", "w.json was not made: no wind"]]);
  // not tried again at each request
  await read("w.json");
  expect(await runs()).toHaveLength(2);
  await write("w.json.ts", "export default () => 3;\n");
  await make();
  expect(await failing()).toEqual([]);
  expect(await read("w.json")).toMatchObject({ text: "3", state: "ok" });
});

inWorkerd("of two scripts that make one file, the first by name does", async () => {
  const { read, on, write, make, asking } = await site({
    "a.json.ts": "export default () => 'ts';\n",
  });
  expect((await read("a.json")).text).toBe("ts");
  await write("a.json.js", "export default () => 'js';\n");
  await make();
  const js = await asking("alice", "js");
  expect(await js("a.json")).toMatchObject({ text: "js", state: "ok" });
  const ran = await on.runScript({ file: "a.json.ts" });
  expect(ran).toMatchObject({
    state: "failed",
    error: { message: "a.json.js makes a.json too: that one is used" },
  });
  expect(await js("a.json")).toMatchObject({ text: "js", state: "ok" });
  expect((await read("a.json")).status).toBe(404);
  // alone again: the data of the other is not taken for its own
  await write("a.json.js", "// nothing\n");
  await make();
  expect(await read("a.json")).toMatchObject({ text: "ts", state: "ok" });
});

inWorkerd("two runs that end together: the data is that of the one started last", async () => {
  const { read, on, runs } = await site({
    "a.txt.ts": `export default async ({ until, is } = {}) => {
  const text = (is ?? "-").repeat(5_000_000);
  while (Date.now() < until) await new Promise((r) => setTimeout(r, 1));
  return text;
};
`,
  });
  await read("a.txt");
  for (const later of [0, 10, 30]) {
    const until = Date.now() + 3000;
    const older = on.runScript({ file: "a.txt.ts", input: { until: until + later, is: "o" } });
    // it runs, and the clock of the next one is a later one
    await vi.waitFor(async () => expect((await runs())[0]?.state).toBe("running"), WAIT);
    await new Promise((r) => setTimeout(r, 50));
    const newer = on.runScript({ file: "a.txt.ts", input: { until, is: "n" } });
    expect((await Promise.all([older, newer])).map((r) => r.state)).toEqual(["ok", "ok"]);
    expect((await read("a.txt")).text.slice(0, 1)).toBe("n");
  }
});

inWorkerd("asked while the code before a fix still runs: the fix answers", async () => {
  const { read, write, make, runs } = await site({
    "w.json.ts": `export default async () => {
  await new Promise((r) => setTimeout(r, 4000));
  throw new Error("old");
};
`,
  });
  const before = read("w.json");
  while (!(await runs()).length) await new Promise((r) => setTimeout(r, 20));
  await write("w.json.ts", "export default () => 3;\n");
  await make();
  expect((await runs())[0]).toMatchObject({ state: "running" });
  expect(await read("w.json")).toMatchObject({ status: 200, text: "3", state: "ok" });
  await before;
});

inWorkerd(
  "a schedule makes the data anew with no page open, and nothing in the project",
  async () => {
    const { app, asking, on, read, runs } = await site({ "w.json.ts": COUNTS });
    await read("w.json");
    let now = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now });
    await on.setSchedule({ file: "w.json.ts", every: "1 hour" });
    now += 60 * 60_000;
    vi.setSystemTime(now);
    const key = await projectKey(SITE);
    await app.host.api(
      ...(["fragment", instanceName(app.runtime, ID, key), "invoke", app.runtime] as const),
      ...([ID, "alarm", [], undefined, key] as const),
    );
    for (let i = 0; i < 200 && (await runs()).some((r) => r.state === "running"); i++)
      await new Promise((r) => setTimeout(r, 25));
    expect(await runs()).toHaveLength(2);
    // a new token: an hour passed
    const { text, at } = await (await asking())("w.json");
    expect(JSON.parse(text).n).toBe(2);
    expect(Math.abs(Date.parse(at ?? "") - now)).toBeLessThan(2000);
    expect(await runs()).toHaveLength(2);
  },
);

inWorkerd("who may not read the script gets none; the preview knows where to ask", async () => {
  const { app, asking } = await site({ "w.json.ts": "export default () => 1;\n", "w.json.js": "" });
  await app.call("share", "carol", "viewer");
  const carol = await asking("carol");
  expect((await carol("w.json")).status).toBe(200);
  await app.call("setRules", [{ path: `${SITE}/w.json.ts`, mode: "hidden", user: "carol" }]);
  expect((await carol("w.json")).status).toBe(404);
  expect((await (await asking("dave"))("w.json")).status).toBeGreaterThanOrEqual(403);
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowPreview, { project: "tools" });
  await tab.until(() => !!tab.model(surfaceId)?.page);
  const { page } = tab.model(surfaceId);
  expect(page).toMatchObject({ fragment: ID, files: { "w.json": `${SITE}/w.json.ts` } });
  expect(page.file).toBeUndefined();
});

inWorkerd(
  "another fragment gets the data as its caller, made anew for a person alone",
  async () => {
    const its = await site({
      "data/t.csv": "-33",
      "data/m.csv.ts": `export default async (_, { files }) => (await files.read("data/t.csv")).text();\n`,
      "data/plain.ts": "export default () => 1;\n",
      "bad.json.ts": "export default () => { throw new Error('no wind'); };\n",
    });
    const { app, write, make, runs } = its;
    const at = (path: string) => ({ uri: `${SITE}/${path}` });
    const as = async (token: string, path: string) => {
      const answer = await app.host.fetch(
        new Request("http://local/api/runtime/run", {
          method: "POST",
          headers: { authorization: `Bearer ${token}` },
          body: JSON.stringify({ name: app.runtime, args: [ReadMade.id, at(path)] }),
        }),
      );
      return ((await answer.json()) as { value?: unknown }).value;
    };
    const agent = asAgent(await app.host.login("alice"), "assistant");
    // an agent starts none, and is told so
    expect(await as(agent, "data/m.csv.ts")).toEqual({
      refused: expect.stringContaining("not run"),
    });
    expect(await runs()).toEqual([]);
    const first = await app.run(ReadMade, at("data/m.csv.ts"));
    expect(first).toMatchObject({ text: "-33", old: false });
    expect(await as(agent, "data/m.csv.ts")).toEqual(first);
    // a file it is made of changed: old for the agent, made again for the person
    await write("data/t.csv", "-44");
    await vi.waitFor(
      async () => expect(await as(agent, "data/m.csv.ts")).toEqual({ ...first, old: true }),
      WAIT,
    );
    expect(await runs()).toHaveLength(1);
    const second = await app.run(ReadMade, at("data/m.csv.ts"));
    expect(second).toMatchObject({ text: "-44", old: false });
    // other code that fails: the data before it, and why
    await write("data/m.csv.ts", "export default () => { throw new Error('gone'); };\n");
    await make();
    expect(await app.run(ReadMade, at("data/m.csv.ts"))).toEqual({
      ...second,
      old: true,
      failed: expect.stringMatching(/^gone\ndata\/m.csv.ts:1$/),
    });
    expect(await app.run(ReadMade, at("bad.json.ts"))).toEqual({
      refused: expect.stringContaining("no wind"),
    });
    // a script that makes none, a file, and who may not read
    for (const path of ["data/plain.ts", "data/t.csv", "none.json"])
      expect(await app.run(ReadMade, at(path))).toEqual({ none: true });
    await app.call("share", "carol", "viewer");
    expect(await app.runAs("carol", ReadMade, at("data/m.csv.ts"))).toMatchObject({ text: "-44" });
    await app.call("setRules", [{ path: at("data/m.csv.ts").uri, mode: "hidden", user: "carol" }]);
    const hidden = await app.runAs("carol", ReadMade, at("data/m.csv.ts")).catch((e) => e.status);
    expect([{ none: true }, 404]).toContainEqual(hidden);
    await expect(app.runAs("mallory", ReadMade, at("data/m.csv.ts"))).rejects.toThrow();
  },
);
