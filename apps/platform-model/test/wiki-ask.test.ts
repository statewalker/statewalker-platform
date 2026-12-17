// The wiki's questions (statewalker/statewalker-platform#313; wiki.core's WikiQuery and snapshots,
// wiki-viewer's answers and reports): a question is answered from the sections a search finds,
// by the model provider (the model proxy) when the user set one, else by quoting them; only the
// citations that resolve to a section found are kept. Answers and reports are saved, frozen.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { localHost } from "@statewalker/core.host.node";
import { vaultAgent } from "@statewalker/core.page.browser/vault";
import { SetProviderKey } from "@statewalker/fragment.model-proxy/api";
import {
  Ask,
  DeleteSnapshot,
  GetSnapshot,
  ListSnapshots,
  RunReport,
  SaveAnswer,
} from "@statewalker/fragment.wiki/api";
import { WriteFile } from "@statewalker/system.files/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { afterEach, expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const RT = "alice/chat";
const KEY = "not-a-real-provider-key";
const ENDPOINT = "org.statewalker.model-proxy/endpoint";

const servers: { close(): void }[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

/** A provider speaking the session's step format; `answer` decides each reply. */
async function provider(answer: (body: Json) => Json) {
  const seen: Json[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    seen.push(body);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(answer(body)));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/next`, seen };
}

async function setup() {
  const h = localHost(catalog, { debug: true });
  const alice = await h.login("alice");
  const call = async (method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${alice}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const json = (await res.json()) as Json;
    if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(json)}`);
    return json;
  };
  await call("create", { id: RT, owner: "alice", application: "org.statewalker.app.chat" });
  servePageFiles(
    h.connect(RT, "storage") as never,
    async () => new MemFilesApi(),
    vaultAgent(async () => "pw"),
  );
  const run = async (command: { id: string }, args: object = {}) =>
    (await call("run", command.id, args)).value;
  await run(WriteFile, {
    uri: "resource://notes/guide/setup.md",
    text: "# Install\nRun the installer, then restart.\n\n# Vector index\nThe vector index persists embeddings to disk.\n",
  });
  await run(WriteFile, {
    uri: "resource://notes/guide/sky.txt",
    text: "Why is the sky blue? Because of Rayleigh scattering.",
  });
  return { h, run };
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

test("with a provider, the model answers from the sections; a citation found nowhere is dropped", async () => {
  const p = await provider(() => ({
    text: "On disk [[/setup.md#vector-index]], not in the cloud [[/nope.md#x]].",
  }));
  const { run } = await setup();
  await run(SetProviderKey, { key: KEY });
  await run(SetSetting, { key: ENDPOINT, value: p.url, scope: "user" });
  const answer = await run(Ask, {
    question: "Where are embeddings persisted?",
    wiki: "notes/guide",
  });
  expect(answer.mode).toBe("model");
  expect(answer.text).toBe("On disk [[/setup.md#vector-index]], not in the cloud.");
  expect(answer.citations.map((c: Json) => c.cite)).toEqual(["[[/setup.md#vector-index]]"]);
  // the step: the sources as a system message, then the question; no tools
  const step = p.seen[0];
  expect(step.tools).toEqual([]);
  expect(step.messages[0].role).toBe("system");
  expect(step.messages[0].text).toContain("[[/setup.md#vector-index]]");
  expect(step.messages[0].text).toContain("persists embeddings to disk");
  expect(step.messages.at(-1)).toEqual({ role: "user", text: "Where are embeddings persisted?" });
  // nothing found: the provider is not asked
  await run(Ask, { question: "kubernetes" });
  expect(p.seen).toHaveLength(1);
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
  const { h } = await setup();
  const tools = ((await h.api("runtime", RT, "tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toContain("org_statewalker_wiki__ask");
  expect(tools.filter((t) => /snapshot|save|report/.test(t))).toEqual([]);
});
