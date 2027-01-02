// A script asks the owner's model, inside workerd (statewalker/statewalker-root#1201): what refuses
// it; what the model is told; an answer from documents, with none that a member does not see; the
// limits of a month and of a visitor's day.

import { testHost } from "@statewalker/core.host.node/testing";
import { defineFragment, provide } from "@statewalker/core.sdk";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import collections from "@statewalker/fragment.collections";
import { Answers, ID as WIKI } from "@statewalker/fragment.wiki/api";
import {
  ID as AGENTS,
  Model,
  type ModelStep,
  type ModelStepAnswer,
  type ModelStepOptions,
} from "@statewalker/system.agents/api";
import { WriteFile } from "@statewalker/system.files/api";
import { beforeEach, expect, test } from "vitest";
import { addressOf } from "../src/ai-limits.js";
import { ID, RowsFromFiles, type ScriptRunDetails } from "../src/api.js";
import { TEMPLATES } from "../src/templates.js";
import { SITE, start, Visit } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

/** The owner's model: it answers what `reply` says, and each answer takes 100 tokens. */
const owner = {
  ready: true,
  asked: [] as [ModelStep, ModelStepOptions | undefined][],
  reply: (_: ModelStep): ModelStepAnswer => ({ text: "Fine" }),
  gate: undefined as Promise<void> | undefined,
  now: 0,
  most: 0,
};
const HUNDRED = { input: 80, output: 20, cached: 0, requests: 1 };
const agents = defineFragment({
  id: AGENTS,
  contributes: [
    provide(Model, {
      level: "workspace",
      create: () => ({
        ready: async () => owner.ready,
        async step(step, options) {
          await owner.gate;
          owner.asked.push([step, options]);
          owner.most = Math.max(owner.most, ++owner.now);
          await new Promise((r) => setTimeout(r, 5));
          owner.now--;
          return { ...owner.reply(step), used: HUNDRED };
        },
      }),
    }),
  ],
});

/** The wiki: it cites the first two of `there` that it may read, after one request of the model. */
let there: string[] = [];
let looked: readonly string[] = [];
const wiki = defineFragment({
  id: WIKI,
  contributes: [
    provide(Answers, {
      level: "workspace",
      create: () => ({
        async from(question, { folders, taken, model }) {
          looked = folders;
          const found = there.filter(taken);
          if (!found.length) return undefined;
          await model({ messages: [{ role: "user", text: question }] });
          const citations = found.slice(0, 2).map((uri) => ({
            wiki: "w",
            uri,
            path: uri.slice("resource://".length),
            section: "a",
            title: "A",
            snippet: "…",
            page: 3,
            cite: `[[/${uri.slice("resource://".length)}#a]]`,
          }));
          return { text: citations.map((c) => `It is so ${c.cite}.`).join(" "), citations };
        },
      }),
    }),
  ],
});

/** What gives typed rows: a document in each step, for 100 tokens; `steps` is what it was asked. */
const rowsOf = { documents: [] as string[], steps: [] as unknown[] };
const extracts = defineFragment({
  id: "org.statewalker.extracts",
  contributes: [
    provide(RowsFromFiles, {
      level: "workspace",
      create: () => {
        let read = 0;
        return {
          async from(asked, { taken, model, left }) {
            rowsOf.steps.push({ ...asked, left });
            if (!asked.going) read = 0;
            const all = rowsOf.documents.filter(taken);
            await model({ messages: [{ role: "user", text: "Read" }] });
            if (++read < all.length) return { more: all.length - read };
            return {
              rows: all.map((uri) => ({ uri, row: { total: "1.00" } })),
              problems: all.slice(1).map((uri) => ({ uri, field: "total", message: "Two" })),
              leftOut: rowsOf.documents.length - all.length,
            };
          },
        };
      },
    }),
  ],
});

/** Asks the model what its input says, in turn; the answers, or why not. */
const THINK = `export default async (all, { ai }) => {
  const done = [];
  for (const [what, ...args] of all)
    done.push(await ai[what](...args).catch((e) => "no: " + e.message));
  return done;
};
`;
const PAGE = `export default async (_, { ai }) =>
  new Response(await ai.text("Hi").catch((e) => "no: " + e.message));
`;
const ASKS = { scripts: { ai: true, triggers: [{ file: "main.ts", on: "http" }] } };

async function thinking(sources: Record<string, string> = {}, manifest: object = ASKS) {
  const its = await start(
    { "think.ts": THINK, "main.ts": PAGE, ...sources },
    { more: [agents, collections, wiki, extracts], manifest: manifest as Record<string, unknown> },
  );
  expect(await its.make()).toEqual([]);
  const run = (...all: unknown[][]): Promise<ScriptRunDetails> =>
    its.on.runScript({ file: "think.ts", input: all });
  const did = async (...all: unknown[][]) => JSON.parse((await run(...all)).answer ?? "null");
  const visit = async (from?: string) => (await its.app.run(Visit, { ...(from && { from }) })).text;
  return { ...its, run, did, visit };
}

beforeEach(() => {
  Object.assign(owner, { ready: true, asked: [], reply: () => ({ text: "Fine" }), most: 0 });
  there = [];
});

inWorkerd("it is refused until the manifest asks and an administrator allows it", async () => {
  const { app, did, on, visit, write } = await thinking({}, { scripts: {} });
  const hi = ["text", "Hi"];
  expect((await on.readGrant({})).ai).toMatchObject({ asked: false, used: 0 });
  expect(await did(hi)).toEqual([expect.stringMatching(/^no: .*an administrator allows it/)]);
  await on.setGrant({ ai: { tokens: 1000 } });
  expect(await did(hi)).toEqual([expect.stringMatching(/^no: .*does not ask for the model/)]);
  await write(".project/manifest.json", JSON.stringify({ name: "tools", natures: [ID], ...ASKS }));
  expect(await did(hi)).toEqual(["Fine"]);
  owner.ready = false;
  expect(await did(hi)).toEqual([expect.stringMatching(/^no: No model is set up/)]);
  owner.ready = true;
  // a visitor has none until it is said how much
  expect(await visit("1.2.3.4")).toMatch(/^no: .*for visitors/);
  expect(owner.asked.length).toBe(1);
  // no one but an administrator allows it
  await app.call("share", "bob", "write");
  await expect(app.runAs("bob", `${ID}/set-grant`, { ai: { tokens: 1000 } })).rejects.toMatchObject(
    { status: 403 },
  );
  await expect(on.setGrant({ ai: { tokens: 1 } })).rejects.toThrow();
});

inWorkerd("a text and data: what the model is told, and what it may not be", async () => {
  const { on, did, run } = await thinking();
  await on.setGrant({ ai: { tokens: 100_000 } });
  const options = { system: "Be brief", use: "fast", maxTokens: 50, for: "other", caller: "alice" };
  const ran = await run(["text", "Hi", options]);
  expect(JSON.parse(ran.answer ?? "")).toEqual(["Fine"]);
  expect(owner.asked).toEqual([
    [
      {
        messages: [
          { role: "system", text: "Be brief" },
          { role: "user", text: "Hi" },
        ],
      },
      { use: "fast", maxTokens: 50, for: ID },
    ],
  ]);
  expect(ran.log.map((l) => l.text)).toEqual(["Asked the model: 100 tokens"]);

  const schema = {
    type: "object",
    properties: { n: { type: "integer" } },
    required: ["n"],
  };
  owner.reply = () => ({ toolCalls: [{ name: "answer", args: { n: 3 } }] });
  expect(await did(["data", "How many?", schema])).toEqual([{ n: 3 }]);
  owner.reply = () => ({ toolCalls: [{ name: "answer", args: { n: "three" } }] });
  expect(await did(["data", "How many?", schema])).toEqual([
    expect.stringMatching(/^no: .*could not be read/),
  ]);
  owner.reply = () => ({ text: "Half of", cut: true });
  expect(await did(["text", "Hi"])).toEqual([expect.stringMatching(/^no: .*cut off/)]);
  // all four were counted
  expect((await on.readGrant({})).ai).toMatchObject({ asked: true, used: 400 });

  const slow = { type: "object", properties: { n: { type: "string", pattern: "(a+)+$" } } };
  const wrong = [
    ["text", ""],
    ["text", { a: 1 }],
    ["text", "x".repeat(200_001)],
    ["text", "Hi", { use: "other" }],
    ["text", "Hi", { maxTokens: 1e9 }],
    ["data", "Hi", { type: "string" }],
    ["data", "Hi"],
    ["data", "Hi", slow],
    ["data", "Hi", { type: "object", properties: { n: { pattern: ["(a+)+$"] } } }],
    ["data", "Hi", { type: "object", $ref: "#/$defs/a", $defs: { a: {} } }],
  ];
  for (const it of wrong) expect(await did(it)).toEqual([expect.stringMatching(/^no: /)]);
  expect(owner.asked.length).toBe(4);
});

inWorkerd("an answer from the project's documents, and from no others", async () => {
  const { app, on, did, write } = await thinking({ "docs/a b.md": "# A", "other.md": "x" });
  await on.setGrant({ ai: { tokens: 100_000 } });
  await app.run(WriteFile, { uri: "resource://w/papers/p.md", text: "# P" });
  there = [
    "resource://w/papers/p.md",
    `${SITE}/docs/private/s.md`,
    `${SITE}/other.md`,
    `${SITE}/docs/a%20b.md`,
  ];
  await write("docs/private/s.md", "secret");
  await app.call("setRules", [{ path: `${SITE}/docs/private`, user: "bob", mode: "hidden" }]);
  expect(await did(["ask", "docs", "Is it so?"])).toEqual([
    {
      text: "It is so [1].",
      sources: [{ path: "docs/a b.md", title: "A", snippet: "…", page: 3 }],
    },
  ]);
  expect(looked).toEqual([`${SITE}/docs`]);
  expect(await did(["ask", "docs/private", "?"], ["ask", "none", "?"], ["ask", "..", "?"])).toEqual(
    [
      expect.stringMatching(/^no: .*is not there, or is hidden/),
      expect.stringMatching(/^no: .*is not there, or is hidden/),
      expect.stringMatching(/^no: .*no path in the project/),
    ],
  );

  const collection = (...files: string[]) => JSON.stringify({ title: "C", files });
  await write("one.collection.json", collection("w/tools/**/*.md", "!w/tools/docs/"));
  expect(await did(["ask", "one.collection.json", "?"])).toEqual([
    { text: "It is so [1].", sources: [expect.objectContaining({ path: "other.md" })] },
  ]);
  await write("two.collection.json", collection("w/papers"));
  expect(await did(["ask", "two.collection.json", "?"])).toEqual([
    expect.stringMatching(/^no: .*is not in this project/),
  ]);
  // a folder that an administrator connected
  await on.setSource({ name: "papers", kind: "folder", address: "resource://w/papers" });
  const paper = { source: "papers", path: "p.md" };
  const its = { text: "It is so [1].", sources: [expect.objectContaining(paper)] };
  expect(
    await did(["ask", "two.collection.json", "?"], ["ask", { source: "papers" }, "?"]),
  ).toEqual([its, its]);
  expect(await did(["ask", { source: "none" }, "?"])).toEqual([expect.stringMatching(/^no: /)]);
  there = [];
  expect(await did(["ask", "docs", "?"])).toEqual([{ text: "", sources: [] }]);
});

inWorkerd(
  "typed rows from documents: a few at a time, each counted, none that is hidden",
  async () => {
    const { app, on, did, run, write } = await thinking();
    await on.setGrant({ ai: { tokens: 1000 } });
    await app.run(WriteFile, { uri: "resource://w/papers/p.md", text: "# P" });
    await write("in/private/s.md", "secret");
    await app.call("setRules", [{ path: `${SITE}/in/private`, user: "bob", mode: "hidden" }]);
    const fields = [{ name: "total", type: "decimal" }];
    rowsOf.documents = [`${SITE}/in/a%20b.md`, `${SITE}/in/c.md`, `${SITE}/in/private/s.md`];
    rowsOf.steps = [];
    const ran = await run(["extract", ["in/**/*.md", "!in/old"], fields, { about: "Euros" }]);
    expect(JSON.parse(ran.answer ?? "")).toEqual([
      {
        rows: [
          { total: "1.00", _file: "in/a b.md" },
          { total: "1.00", _file: "in/c.md" },
        ],
        problems: [{ file: "in/c.md", field: "total", message: "Two" }],
        leftOut: 1,
      },
    ]);
    const asked = {
      project: SITE,
      files: ["w/tools/in/**/*.md", "!w/tools/in/old"],
      fields,
      options: { about: "Euros" },
    };
    expect(rowsOf.steps).toEqual([
      { ...asked, going: false, left: 1000 },
      { ...asked, going: true, left: 900 },
    ]);
    expect(ran.log.map((l) => l.text)).toEqual(Array(2).fill("Asked the model: 100 tokens"));

    // another project's files only through a folder that an administrator connected
    rowsOf.documents = ["resource://w/papers/p.md"];
    const papers = { source: "papers", path: "*.md" };
    expect(await did(["extract", papers, fields], ["extract", "../papers", fields])).toEqual([
      expect.stringMatching(/^no: .*no data source/),
      expect.stringMatching(/^no: .*no path in the project/),
    ]);
    await on.setSource({ name: "papers", kind: "folder", address: "resource://w/papers" });
    expect(await did(["extract", papers, fields])).toEqual([
      { rows: [{ total: "1.00", _file: "p.md" }], problems: [], leftOut: 0 },
    ]);
    expect(await did(["extract", ["!in"], fields])).toEqual([
      expect.stringMatching(/Name the files/),
    ]);
    // the limit ends it between two steps
    rowsOf.documents = Array.from({ length: 9 }, (_, n) => n).map((n) => `${SITE}/in/${n}.md`);
    expect(await did(["extract", "in", fields])).toEqual([
      expect.stringMatching(/^no: .*1000 of 1000 tokens/),
    ]);
  },
);

inWorkerd("the limits: a month's for all, a day's for each visitor", async () => {
  const { on, did, visit } = await thinking();
  await on.setGrant({ ai: { tokens: 1000, visitor: 150 } });
  expect(await Promise.all([visit("1.2.3.4"), visit("9.9.9.9, 1.2.3.4")])).toEqual([
    "Fine",
    "Fine",
  ]);
  expect(await visit("9.9.9.9, 1.2.3.4")).toMatch(/^no: This visitor used/);
  expect(await visit("1.2.3.5")).toBe("Fine");
  expect((await on.readGrant({})).ai.used).toBe(300);
  // a run by hand has the project's limit alone
  expect(await did(...Array(7).fill(["text", "Hi"]))).toEqual(Array(7).fill("Fine"));
  expect(await did(["text", "Hi"])).toEqual([expect.stringMatching(/1000 of 1000 tokens/)]);
  expect(await visit("1.2.3.6")).toMatch(/^no: .*1000 of 1000 tokens/);
  // not what a raised limit gives back
  await on.setGrant({ ai: { tokens: 1100 } });
  expect(await did(["text", "Hi"], ["text", "Hi"])).toEqual([
    "Fine",
    expect.stringMatching(/^no:/),
  ]);
});

inWorkerd("a run asks one thing at a time", async () => {
  const { on } = await thinking({
    "many.ts": `export default async (_, { ai }) => {
  const all = await Promise.allSettled(Array.from({ length: 30 }, () => ai.text("Hi")));
  return all.filter((a) => a.status === "fulfilled").length;
};\n`,
  });
  await on.setGrant({ ai: { tokens: 1000 } });
  // at once they would all pass under the limit
  expect((await on.runScript({ file: "many.ts" })).answer).toBe("10");
  expect(owner.most).toBe(1);
});

inWorkerd("what a run left behind is counted before the same one asks again", async () => {
  const { on, visit } = await thinking({
    "main.ts": `export default async (_, { ai }) => {
  ai.text("Hi").catch(() => {});
  await new Promise((r) => setTimeout(r, 50));
  return new Response("gone");
};\n`,
  });
  await on.setGrant({ ai: { tokens: 1000, visitor: 100 } });
  let open = () => {};
  owner.gate = new Promise((resolve) => {
    open = resolve;
  });
  for (let i = 0; i < 4; i++) expect(await visit("1.2.3.4")).toBe("gone");
  open();
  owner.gate = undefined;
  await expect.poll(async () => (await on.readGrant({})).ai.used).toBe(100);
  expect(await visit("1.2.3.4")).toBe("gone");
  expect(owner.asked.length).toBe(1);
});

inWorkerd("data that a visitor has made: it is their request too", async () => {
  const { app, on } = await thinking({
    "sum.json.ts": "export default async (_, { ai }) => ({ said: await ai.text('Hi') });\n",
  });
  await on.setGrant({ ai: { tokens: 1000 } });
  const sum = () => app.run(Visit, { path: "/sum.json" });
  expect((await sum()).status).toBe(500);
  expect(owner.asked.length).toBe(0);
  // made by hand it is there for them
  await on.runScript({ file: "sum.json.ts" });
  expect(await sum()).toEqual({ status: 200, text: '{"said":"Fine"}' });
});

inWorkerd("one who may ask no more does not keep data from the others", async () => {
  const { app, on } = await thinking({
    "sum.json.ts": `export default async (_, { ai }) => {
  try {
    return { said: await ai.text("Hi") };
  } catch {
    return { said: "nothing" };
  }
};\n`,
    "more.json.ts": "export default async (_, { ai }) => ({ said: await ai.text('Hi') });\n",
    "main.ts": `export default async (request, { ai }) => {
  if (!request.url.endsWith("/slow")) return new Response(await ai.text("Hi"));
  await new Promise((r) => setTimeout(r, 700));
  return new Response("slow");
};\n`,
  });
  await on.setGrant({ ai: { tokens: 1000, visitor: 100 } });
  const get = (from: string, path: string) => app.run(Visit, { from, path });
  const [first, second] = ["1.1.1.1", "2.2.2.2"];
  expect((await get(first, "/")).text).toBe("Fine");
  expect((await get(first, "/sum.json")).status).toBe(500);
  const asked = owner.asked.length;
  const both = await Promise.all([get(first, "/sum.json"), get(second, "/sum.json")]);
  expect(both[1]).toEqual({ status: 200, text: '{"said":"Fine"}' });
  expect(owner.asked.length).toBe(asked + 1);
  // made: it is there for all
  expect((await get(first, "/sum.json")).text).toBe('{"said":"Fine"}');

  // all wait behind a busy page for the run that is refused: it is made once for them
  const slow = Array.from({ length: 6 }, (_, i) => get(`3.3.3.${i}`, "/slow"));
  await new Promise((r) => setTimeout(r, 300));
  const waiting = [get(first, "/more.json")];
  await new Promise((r) => setTimeout(r, 100));
  for (let i = 0; i < 5; i++) waiting.push(get(`4.4.4.${i}`, "/more.json"));
  const [refused, ...others] = await Promise.all(waiting);
  await Promise.all(slow);
  expect(refused?.status).toBe(500);
  expect(others.map((o) => o.status)).toEqual([200, 200, 200, 200, 200]);
  expect(owner.asked.length).toBe(asked + 2);
});

inWorkerd("a script of an agent that files are closed to asks about no documents", async () => {
  const { app, on } = await thinking();
  await app.run(WriteFile, { uri: "resource://w/hr/pay/a.md", text: "SALARY" });
  await on.setSource({ name: "pay", kind: "folder", address: "resource://w/hr" });
  await on.setGrant({ ai: { tokens: 100_000 } });
  there = ["resource://w/hr/pay/a.md"];
  rowsOf.documents = there;
  const from = { source: "pay", path: "pay/*.md" };
  const input = [
    ["ask", { source: "pay" }, "?"],
    ["extract", from, [{ name: "total", type: "decimal" }]],
    ["text", "Hi"],
  ];
  const agent = asAgent((await app.host.login("alice")) as string, "assistant");
  const ran = async (token: string) => {
    const res = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: app.runtime,
          args: [`${ID}/run`, { file: "think.ts", input }],
        }),
      }),
    );
    return JSON.parse(((await res.json()) as { value: { answer: string } }).value.answer);
  };
  expect(await ran(agent)).toEqual([
    expect.objectContaining({ text: "It is so [1]." }),
    expect.objectContaining({ rows: [expect.objectContaining({ total: "1.00" })] }),
    "Fine",
  ]);
  expect(await ran(withinFiles(agent, ["**", "!w/hr/pay"]))).toEqual([
    expect.stringMatching(/^no: .*is refused to this run/),
    expect.stringMatching(/^no: .*is refused to this run/),
    "Fine",
  ]);
});

test("where a visitor comes from: the nearest server says", () => {
  const from = (value: string, name = "X-Forwarded-For") => addressOf([[name, value]]);
  expect(from("1.1.1.1, 2.2.2.2")).toBe("2.2.2.2");
  expect(from("3.3.3.3", "cf-connecting-ip")).toBe("3.3.3.3");
  expect(from("2001:DB8:1:2:3:4:5:6")).toBe("2001:db8:1:2");
  expect(from("2001:db8::1")).toBe("2001:db8:0:0");
  expect(from("::1")).toBe("0:0:0:0");
  expect(from("::ffff:1.2.3.4")).toBe("::ffff:1.2.3.4");
  expect(addressOf([])).toBe("");
});

inWorkerd(
  "the two templates: a page that answers, a digest kept once for each change",
  async () => {
    const its = await thinking();
    const { app, on } = its;
    const files = (id: string) =>
      TEMPLATES.find((t) => t.id === `${ID}/${id}`)?.files("tools") ?? {};
    await on.setGrant({ ai: { tokens: 100_000, visitor: 1000 } });
    for (const [path, text] of Object.entries(files("answers"))) await its.write(path, text);
    expect(await its.make()).toEqual([]);
    expect(await its.visit()).toContain("<form method=");
    there = [`${SITE}/docs/opening-hours.md`];
    const asked = await app.run(Visit, { question: "Open <now>?" });
    expect(asked.text).toContain("&#60;now&#62;?");
    expect(asked.text).toContain('It is so <a href="#source-1">[1]</a>.');
    expect(asked.text).toContain("<small>docs/opening-hours.md</small>");
    // the reason is the log's
    await on.setGrant({});
    const refused = await app.run(Visit, { question: "Open?" });
    expect([refused.status, refused.text.includes("administrator")]).toEqual([503, false]);

    await on.setGrant({ ai: { tokens: 100_000 } });
    const digest = { title: "Leaflets", points: ["Anna fetches them"] };
    owner.reply = () => ({ toolCalls: [{ name: "answer", args: digest }] });
    for (const [path, text] of Object.entries(files("digest"))) await its.write(path, text);
    expect(await its.make()).toEqual([]);
    const night = async () => JSON.parse((await on.runScript({ file: "digest.ts" })).answer ?? "");
    expect(await night()).toEqual(digest);
    expect(owner.asked.at(-1)?.[0].messages.at(-1)?.text).toContain("File notes/first.md:");
    expect(await night()).toBe("Nothing new");
    expect(await its.visit()).toContain("<li>Anna fetches them</li>");
  },
);
