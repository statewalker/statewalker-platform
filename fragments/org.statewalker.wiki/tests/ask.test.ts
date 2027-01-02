// The wiki's ask on its own test application (statewalker-platform#338): the wiki answers from its
// sections, through the owner's model (system.agents' `Model`, statewalker/statewalker-root#944;
// here the scripted model over HTTP) when she chose one and set its key (a page holds the vault),
// or quotes them; saved answers and reports are frozen snapshots. Tested through its commands.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { servePageFiles } from "@statewalker/core.host/page";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { command, defineFragment, withServer } from "@statewalker/core.sdk";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { declare, s } from "@statewalker/core.sdk/schema";
import { vaultAgent } from "@statewalker/core.shell.browser/vault";
import assistantRuntime from "@statewalker/fragment.assistant";
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import chatRuntime from "@statewalker/fragment.chat";
import { server as chatServer } from "@statewalker/fragment.chat/server";
import { MakeCollection } from "@statewalker/fragment.collections/api";
import searchRuntime from "@statewalker/fragment.search";
import { server as searchServer } from "@statewalker/fragment.search/server";
import agentsRuntime from "@statewalker/system.agents";
import { GetModelUsage, Model, SetProviderKey } from "@statewalker/system.agents/api";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import filesRuntime from "@statewalker/system.files";
import { MountStorage, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { afterEach, expect, test } from "vitest";
import {
  Answers,
  Ask,
  DeleteSnapshot,
  GetSnapshot,
  ID,
  ListSnapshots,
  RunReport,
  SaveAnswer,
  SearchWiki,
} from "../src/api.js";
import { build, markdown } from "./app-catalog.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const wiki = await fragmentPackage(new URL("..", import.meta.url));

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);
const search = withServer(searchRuntime, searchServer);
// the assistant's and the chat's runtime halves and their server parts, built apart: paired
const assistant = withServer(assistantRuntime, assistantServer);
const chat = withServer(chatRuntime, chatServer);
// system.agents' halves are built apart: its runtime half, its server part, its version
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const fragments = () => [
  l10n,
  workbench,
  files,
  markdown,
  build,
  search,
  agents,
  assistant,
  chat,
  wiki,
];
const KEY = "not-a-real-provider-key";
const SETTING = (key: string) => `system.agents/${key}`;

const servers: Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

/** The scripted model at an OpenAI-compatible endpoint: `SAY <text>` answers the text. */
async function provider(
  /** What it answers instead of the script's own, with the messages it was sent. */
  says: (asked: Json) => Json | undefined = () => undefined,
): Promise<{ base: string; model: ScriptedModel; asked: Json[] }> {
  const model = scriptedModel();
  const asked: Json[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    if (body.messages) asked.push(body);
    const said = body.messages && says(body);
    if (said) {
      // a stream of one piece, or a whole answer
      const finish_reason = said.tool_calls ? "tool_calls" : "stop";
      const id = { id: "said", created: 0, model: "scripted-model" };
      const message = { role: "assistant", content: null, ...said };
      const delta = {
        ...message,
        tool_calls: said.tool_calls?.map((c: Json, index: number) => ({ index, ...c })),
      };
      res.writeHead(200, {
        "content-type": body.stream ? "text/event-stream" : "application/json",
      });
      res.end(
        body.stream
          ? `data: ${JSON.stringify({ ...id, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason }] })}\n\ndata: [DONE]\n\n`
          : JSON.stringify({
              ...id,
              object: "chat.completion",
              choices: [{ index: 0, message, finish_reason }],
              usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
            }),
      );
      return;
    }
    const answer = await model.fetch(
      new Request(`http://127.0.0.1${req.url}`, {
        method: req.method,
        headers: Object.entries(req.headers).flatMap(([k, v]) =>
          typeof v === "string" ? [[k, v] as [string, string]] : [],
        ),
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
    );
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, model, asked };
}

async function setup(more: ReturnType<typeof fragments> = []) {
  const app = await testApplication([...fragments(), ...more], { owner: "alice" });
  servePageFiles(
    app.host.connect(app.runtime, "storage") as never,
    async () => new MemFilesApi(),
    vaultAgent(async () => "pw"),
  );
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const h = { sleep: () => app.sleep() };
  await run(WriteFile, {
    uri: "resource://notes/guide/setup.md",
    text: "# Install\nRun the installer, then restart.\n\n# Vector index\nThe vector index persists embeddings to disk.\n",
  });
  await run(WriteFile, {
    uri: "resource://notes/guide/sky.txt",
    text: "Why is the sky blue? Because of Rayleigh scattering.",
  });
  return { app, h, run };
}

/** The owner chooses the model at `endpoint`. */
async function choose(run: Awaited<ReturnType<typeof setup>>["run"], endpoint: string) {
  await run(SetProviderKey, { key: KEY });
  for (const [key, value] of Object.entries({
    provider: "openai",
    endpoint,
    model: "scripted-model",
  }))
    await run(SetSetting, { key: SETTING(key), value, scope: "user" });
}

/** The model's call for other searches. */
const searching = (...searches: string[]) => ({
  tool_calls: [
    {
      id: `call-${searches.join("-")}`,
      type: "function",
      function: { name: "search", arguments: JSON.stringify({ searches }) },
    },
  ],
});

test("without a provider, an answer quotes the sections found, each cited", async () => {
  const { run } = await setup();
  const answer = await run(Ask, { question: "Where does the vector index persist embeddings?" });
  expect(answer.mode).toBe("extractive");
  expect(answer.question).toBe("Where does the vector index persist embeddings?");
  expect(answer.citations[0]).toMatchObject({
    wiki: "notes/guide",
    uri: "resource://notes/guide/setup.md",
    section: "vector-index",
    cite: "[[/setup.md#vector-index]]",
  });
  expect(answer.text).toContain("persists embeddings to disk");
  expect(answer.text).toContain("[[/setup.md#vector-index]]");
  // nothing found: it says so
  const none = await run(Ask, { question: "kubernetes" });
  expect(none.citations).toEqual([]);
  expect(none.text).toMatch(/nothing/i);
  expect(none.text).toContain("Agents' model");
  // a passage that shares one word of several is no answer (platform#910)
  const far = await run(Ask, { question: "Who runs the marathon in the city of Lyon?" });
  expect((await run(SearchWiki, { query: far.question })).results).not.toEqual([]);
  expect([far.citations, far.text]).toEqual([[], none.text]);
});

test("with the owner's model, it answers from the sections; a citation found nowhere is dropped", async () => {
  const p = await provider();
  const { run } = await setup();
  await choose(run, p.base);
  const question =
    "SAY On disk [[/setup.md#vector-index]], not in the cloud [[/nope.md#x]]. Where does the vector index persist embeddings?";
  const answer = await run(Ask, { question, wiki: "notes/guide" });
  expect(answer.mode).toBe("model");
  expect(answer.text).toBe(
    "On disk [[/setup.md#vector-index]], not in the cloud. Where does the vector index persist embeddings?",
  );
  expect(answer.citations.map((c: Json) => c.cite)).toEqual(["[[/setup.md#vector-index]]"]);
  // one request: the sources as the system prompt, then the question; it may ask for another search;
  // the owner's key
  expect(p.model.requests).toHaveLength(1);
  const [sent] = p.model.requests;
  expect(sent?.tools).toHaveLength(1);
  expect(sent?.system).toContain("[[/setup.md#vector-index]]");
  expect(sent?.system).toContain("persists embeddings to disk");
  expect(sent?.messages.map((m) => m.role)).toEqual(["system", "user"]);
  expect(sent?.messages.at(-1)?.text).toBe(question);
  expect(sent?.authorization).toBe(`Bearer ${KEY}`);
  // the owner sees what it used under the wiki
  expect((await run(GetModelUsage)).lines.map((l: Json) => l.for)).toEqual([ID]);
  // nothing found, and the model names no other words: it is not taken at its word
  const none = await run(Ask, { question: "kubernetes" });
  expect([none.mode, none.text]).toEqual(["extractive", expect.stringMatching(/nothing/i)]);
  expect(p.model.requests).toHaveLength(2);
});

test("where the sources do not answer, it searches again with the model's words, and answers from all it found", async () => {
  const p = await provider(({ messages }) => {
    const sources = JSON.stringify(messages[0]);
    return sources.includes("restart")
      ? { content: "Run it, then restart [[/setup.md#install]]." }
      : searching("installer restart", "Rayleigh scattering");
  });
  const { run } = await setup();
  await choose(run, p.base);
  const answer = await run(Ask, { question: "Comment mettre le programme en place ?" });
  expect(answer).toMatchObject({
    mode: "model",
    text: "Run it, then restart [[/setup.md#install]].",
  });
  expect(answer.citations.map((c: Json) => c.section)).toEqual(["install"]);
  expect(p.asked).toHaveLength(2);
  const [first, second] = p.asked.map(({ messages }) => JSON.stringify(messages[0]));
  expect(first).not.toContain("restart");
  // what each of its searches found
  expect(second).toContain("Rayleigh");
});

test("it searches three times at most, never twice for the same, and then has to answer", async () => {
  const words = ["installer", "sky", "vector", "disk"];
  const p = await provider(({ tools }) =>
    tools?.length ? searching(words.shift() ?? "none") : { content: "The documents do not say." },
  );
  const { run } = await setup();
  await choose(run, p.base);
  const answer = await run(Ask, { question: "kubernetes" });
  expect(answer.text).toBe("The documents do not say.");
  expect(p.asked.map(({ tools }) => tools?.length ?? 0)).toEqual([1, 1, 0]);
  expect(words).toEqual(["vector", "disk"]);

  // words that find nothing new: it answers from what it has, with no further search
  const same = await provider(({ tools }) =>
    tools?.length ? searching("Install", "kubernetes") : { content: "Restart it." },
  );
  await choose(run, same.base);
  expect((await run(Ask, { question: "installer restart" })).text).toBe("Restart it.");
  expect(same.asked).toHaveLength(2);
});

test("other words find another part of a long section it has read a part of", async () => {
  const p = await provider(({ messages }) =>
    JSON.stringify(messages[0]).includes("0.42 euro")
      ? { content: "0.42 euro [[/rules.md#rules]]." }
      : searching("reimbursement mileage"),
  );
  const { run } = await setup();
  const long = Array.from({ length: 900 }, (_, i) => `Rule ${i} of the office.`).join("\n");
  await run(WriteFile, {
    uri: "resource://notes/guide/rules.md",
    text: `# Rules\nA private vehicle is parked behind.\n${long}\nThe reimbursement of mileage is 0.42 euro.`,
  });
  await choose(run, p.base);
  const answer = await run(Ask, { question: "private vehicle" });
  expect(answer.text).toBe("0.42 euro [[/rules.md#rules]].");
  expect(answer.citations).toHaveLength(1);
});

test("what the model says beside a search it made before is not its answer", async () => {
  const p = await provider(({ tools }) =>
    tools?.length
      ? { content: "Let me search the documents again.", ...searching("sky") }
      : { content: "The documents do not say." },
  );
  const { run } = await setup();
  await choose(run, p.base);
  expect((await run(Ask, { question: "kubernetes" })).text).toBe("The documents do not say.");
});

test("a search of the wikis gives the sections' texts, cut to the size asked for", async () => {
  const { run } = await setup();
  const long = Array.from({ length: 200 }, (_, i) => `Line ${i} of the log.`).join("\n");
  await run(WriteFile, {
    uri: "resource://notes/guide/log.md",
    text: `# Log\n${long}\nThe zeppelin landed.\n${long}`,
  });
  const { results } = await run(SearchWiki, { query: "zeppelin", size: 500 });
  expect(results[0].text).toContain("The zeppelin landed.");
  expect(results[0].text.length).toBeLessThan(510);
  expect((await run(SearchWiki, { query: "zeppelin" })).results[0].text).toBeUndefined();
});

test("answers and reports are saved, frozen, listed, read and deleted; they survive a sleep", async () => {
  const { h, run } = await setup();
  const answer = await run(Ask, { question: "Why is the sky blue?" });
  const saved = await run(SaveAnswer, { answer });
  const report = await run(RunReport, {
    title: "Basics",
    questions: ["How do I install it?", "Why is the sky blue?"],
  });
  h.sleep();
  const { snapshots } = await run(ListSnapshots);
  expect(snapshots.map((s: Json) => [s.kind, s.title, s.count])).toEqual([
    ["report", "Basics", 2],
    ["answer", "Why is the sky blue?", 1],
  ]);
  const read = await run(GetSnapshot, { id: report.id });
  expect(read.answers.map((a: Json) => a.question)).toEqual([
    "How do I install it?",
    "Why is the sky blue?",
  ]);
  expect(read.answers[0].citations[0].cite).toBe("[[/setup.md#install]]");
  // frozen: a later change of the wiki leaves it as it was
  await run(WriteFile, { uri: "resource://notes/guide/sky.txt", text: "Changed." });
  expect((await run(GetSnapshot, { id: saved.id })).answers[0].text).toContain("Rayleigh");
  await run(DeleteSnapshot, { id: saved.id, confirm: false });
  expect((await run(ListSnapshots)).snapshots).toHaveLength(1);
  await expect(run(GetSnapshot, { id: saved.id })).rejects.toThrow(/no snapshot/i);
  await expect(run(RunReport, { title: "Empty", questions: [] })).rejects.toThrow(/question/i);
  await expect(run(SaveAnswer, { answer: { question: 1 } })).rejects.toThrow(/not an answer/i);
});

test("asked of a collection, it answers from its documents alone, of any project", async () => {
  const p = await provider();
  const collections = await fragmentPackage(
    new URL("../../org.statewalker.collections/", import.meta.url),
  );
  const { app, run } = await setup([collections]);
  await run(MountStorage, { type: "memory", values: {}, title: "Lab", mountPoint: "lab" });
  // at the top of a project, which is in no wiki, and in another folder
  await run(WriteFile, {
    uri: "resource://lab/embeddings.md",
    text: "# Sizes\nembeddings of 768\n",
  });
  await run(WriteFile, { uri: "resource://lab/drafts/old.md", text: "# Old\nembeddings of 2\n" });
  const { uri: collection } = await run(MakeCollection, {
    title: "Vectors",
    files: ["lab", "!lab/drafts/", "notes/guide/sky.txt"],
  });

  const quoted = await run(Ask, { question: "embeddings", collection });
  expect(quoted).toMatchObject({ mode: "extractive", collection });
  expect(quoted.wiki).toBeUndefined();
  expect(quoted.citations).toEqual([
    expect.objectContaining({
      wiki: "lab",
      uri: "resource://lab/embeddings.md",
      path: "lab/embeddings.md",
      cite: "[[/lab/embeddings.md#sizes]]",
    }),
  ]);
  const none = await run(Ask, { question: "installer", collection });
  expect(none).toMatchObject({ citations: [], text: expect.stringMatching(/in the collection/) });

  // the model is given those documents alone, also by its own searches
  await choose(run, p.base);
  const said = "SAY 768 [[/lab/embeddings.md#sizes]] [[/lab/drafts/old.md#old]] embeddings";
  const answer = await run(Ask, { question: said, collection });
  expect(answer.citations.map((c: Json) => c.path)).toEqual(["lab/embeddings.md"]);
  expect(p.model.requests[0]?.system).toContain("embeddings of 768");
  expect(p.model.requests[0]?.system).not.toMatch(/embeddings of 2|persists embeddings/);
  // saved, and read again
  const saved = await run(SaveAnswer, { answer });
  expect((await run(GetSnapshot, { id: saved.id })).answers[0].collection).toBe(collection);

  // no collection there, for the owner and for an agent that may not read its file
  await expect(
    run(Ask, { question: "x", collection: "resource://lab/no.collection.json" }),
  ).rejects.toThrow(/no collection/i);
  const agent = asAgent(await app.host.login("alice"), "assistant");
  const as = async (token: string) => {
    const res = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: app.runtime,
          args: [Ask.id, { question: said, collection }],
        }),
      }),
    );
    return (await res.json()) as Json;
  };
  expect((await as(withinFiles(agent, ["notes"]))).error.code).toBe("not-found");
  // an agent that may read it is answered
  const { value } = await as(agent);
  expect(value.citations.map((c: Json) => c.path)).toEqual(["lab/embeddings.md"]);
});

test("a collection of more names than a token carries is searched among many other files", async () => {
  const collections = await fragmentPackage(
    new URL("../../org.statewalker.collections/", import.meta.url),
  );
  const { app, run } = await setup([collections]);
  for (let i = 0; i < 110; i++)
    await run(WriteFile, { uri: `resource://notes/more/${i}.md`, text: "embeddings embeddings" });
  await run(WriteFile, { uri: "resource://notes/guide/b.md", text: "no embeddings here" });
  const long = Array.from({ length: 60 }, (_, i) => `notes/none/${i}${"x".repeat(400)}`);
  const { uri: collection } = await run(MakeCollection, {
    title: "Long",
    files: ["notes/guide/*.md", "!notes/guide/b.md", ...long],
  });
  const { citations } = await run(Ask, { question: "embeddings", collection });
  expect(citations.map((c: Json) => c.path)).toEqual(["notes/guide/setup.md"]);
  // the runtime's own work has no rights to narrow
  const own = await app.call("run", Ask.id, { question: "embeddings", collection });
  expect((own as Json).citations.map((c: Json) => c.path)).toEqual(["notes/guide/setup.md"]);
});

test("an application without collections says that there is none", async () => {
  const { run } = await setup();
  const collection = "resource://lab/collections/a.collection.json";
  await expect(run(Ask, { question: "x", collection })).rejects.toThrow(/no collection/i);
});

test("ask is an agent's and MCP's read; saving is not", async () => {
  const { app } = await setup();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toContain("org_statewalker_wiki__ask");
  expect(tools.filter((t) => /snapshot|save|report/.test(t))).toEqual([]);
});

test("another fragment has an answer from the files it chose, by the model it gave", async () => {
  const From = declare("tests.asker").command("from", {
    title: "From",
    input: { question: s.string(), folder: s.string(), not: s.optional(s.string()) },
    output: s.object({ used: s.number(), answer: s.optional(s.unknown()) }),
  });
  const asker = defineFragment({
    id: "tests.asker",
    contributes: [
      command(From, async (ctx, { question, folder, not }) => {
        let used = 0;
        const answer = await ctx.get(Answers).from(question, {
          folders: [folder],
          taken: (uri) => uri !== not,
          model: async (step) => {
            const its = await ctx.get(Model).step(step, { for: "tests.asker" });
            used += (its.used?.input ?? 0) + (its.used?.output ?? 0);
            return its;
          },
        });
        return { used, ...(answer && { answer }) };
      }),
    ],
  });
  const { app, run } = await setup([asker]);
  const said =
    "SAY It does [[/notes/guide/setup.md#vector-index]], and [[/notes/guide/none.md#x]].";
  const { base, asked } = await provider();
  await choose(run, base);
  const ask = (args: object) => app.run(From, args as never) as Promise<Json>;
  const folder = "resource://notes/guide";
  const its = await ask({ question: `${said} vector index`, folder });
  expect(its.answer).toMatchObject({
    text: "It does [[/notes/guide/setup.md#vector-index]], and. vector index",
    citations: [{ uri: `${folder}/setup.md`, section: "vector-index" }],
  });
  expect(its.used).toBeGreaterThan(0);
  // what it does not take is not told to the model
  const setupFile = `${folder}/setup.md`;
  await ask({ question: "vector index installer sky", folder, not: setupFile });
  expect(JSON.stringify(asked.at(-1))).not.toContain("persists");
  expect(await ask({ question: "vector", folder: "resource://notes/none" })).not.toHaveProperty(
    "answer",
  );
});
