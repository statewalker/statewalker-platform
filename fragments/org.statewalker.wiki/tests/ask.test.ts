// The wiki's ask on its own test application (statewalker-platform#338): the wiki answers from its
// sections, through the owner's model (system.agents' `Model`, statewalker/statewalker-root#944;
// here the scripted model over HTTP) when she chose one and set its key (a page holds the vault),
// or quotes them; saved answers and reports are frozen snapshots. Tested through its commands.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { servePageFiles } from "@statewalker/core.host/page";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import { vaultAgent } from "@statewalker/core.shell.browser/vault";
import assistantRuntime from "@statewalker/fragment.assistant";
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import chatRuntime from "@statewalker/fragment.chat";
import { server as chatServer } from "@statewalker/fragment.chat/server";
import searchRuntime from "@statewalker/fragment.search";
import { server as searchServer } from "@statewalker/fragment.search/server";
import agentsRuntime from "@statewalker/system.agents";
import { SetProviderKey } from "@statewalker/system.agents/api";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import filesRuntime from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { afterEach, expect, test } from "vitest";
import {
  Ask,
  DeleteSnapshot,
  GetSnapshot,
  ListSnapshots,
  RunReport,
  SaveAnswer,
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
async function provider(): Promise<{ base: string; model: ScriptedModel }> {
  const model = scriptedModel();
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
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
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, model };
}

async function setup() {
  const app = await testApplication(fragments(), { owner: "alice" });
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
});

test("with the owner's model, it answers from the sections; a citation found nowhere is dropped", async () => {
  const p = await provider();
  const { run } = await setup();
  await run(SetProviderKey, { key: KEY });
  for (const [key, value] of Object.entries({
    provider: "openai",
    endpoint: p.base,
    model: "scripted-model",
  }))
    await run(SetSetting, { key: SETTING(key), value, scope: "user" });
  const question =
    "SAY On disk [[/setup.md#vector-index]], not in the cloud [[/nope.md#x]]. Where does the vector index persist embeddings?";
  const answer = await run(Ask, { question, wiki: "notes/guide" });
  expect(answer.mode).toBe("model");
  expect(answer.text).toBe(
    "On disk [[/setup.md#vector-index]], not in the cloud. Where does the vector index persist embeddings?",
  );
  expect(answer.citations.map((c: Json) => c.cite)).toEqual(["[[/setup.md#vector-index]]"]);
  // one request: the sources as the system prompt, then the question; no tools; the owner's key
  expect(p.model.requests).toHaveLength(1);
  const [sent] = p.model.requests;
  expect(sent?.tools).toEqual([]);
  expect(sent?.system).toContain("[[/setup.md#vector-index]]");
  expect(sent?.system).toContain("persists embeddings to disk");
  expect(sent?.messages.map((m) => m.role)).toEqual(["system", "user"]);
  expect(sent?.messages.at(-1)?.text).toBe(question);
  expect(sent?.authorization).toBe(`Bearer ${KEY}`);
  // nothing found: the model is not asked
  await run(Ask, { question: "kubernetes" });
  expect(p.model.requests).toHaveLength(1);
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
  await run(DeleteSnapshot, { id: saved.id });
  expect((await run(ListSnapshots)).snapshots).toHaveLength(1);
  await expect(run(GetSnapshot, { id: saved.id })).rejects.toThrow(/no snapshot/i);
  await expect(run(RunReport, { title: "Empty", questions: [] })).rejects.toThrow(/question/i);
  await expect(run(SaveAnswer, { answer: { question: 1 } })).rejects.toThrow(/not an answer/i);
});

test("ask is an agent's and MCP's read; saving is not", async () => {
  const { app } = await setup();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toContain("org_statewalker_wiki__ask");
  expect(tools.filter((t) => /snapshot|save|report/.test(t))).toEqual([]);
});
