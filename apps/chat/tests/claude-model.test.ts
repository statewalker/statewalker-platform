// The Claude CLI as a model (scripts/claude-model.ts): what a request becomes and what comes back,
// with a stand-in for the CLI; and, only when asked for with CLAUDE_CLI=1 (a CLI that is signed
// in; it spends the usage of whoever runs it), a site written from files by the real one.

import { request } from "node:http";
import { fileURLToPath } from "node:url";
import { servePageFiles } from "@statewalker/core.host/page";
import { localHost } from "@statewalker/core.host.node";
import { vaultAgent } from "@statewalker/core.shell.browser/vault";
import { WriteSite } from "@statewalker/fragment.sites/api";
import { Ask } from "@statewalker/fragment.wiki/api";
import { SetProviderKey } from "@statewalker/system.agents/api";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { GetJob } from "@statewalker/system.jobs/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { afterEach, expect, test } from "vitest";
import { catalog } from "../catalog.ts";
import { type ClaudeModel, type ClaudeOptions, serveClaude } from "../scripts/claude-model.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const STAND_IN = [process.execPath, fileURLToPath(new URL("claude-stand-in.ts", import.meta.url))];
let served: ClaudeModel | undefined;
afterEach(() => served?.close());
const serve = async (options: ClaudeOptions) => {
  served = await serveClaude(options);
  return served;
};

async function complete(base: string, messages: object[], more: object = {}) {
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    body: JSON.stringify({ messages, ...more }),
  });
  return { status: res.status, body: (await res.json()) as Json };
}
const user = (content: string) => ({ role: "user", content });
const tools = [{ type: "function", function: { name: "facts", parameters: { type: "object" } } }];

test("a text, a call of a tool, and a refusal come back as a provider gives them", async () => {
  const { base } = await serve({ command: STAND_IN, budget: 10 });
  const system = { role: "system", content: "Be brief." };
  const text = await complete(base, [system, user("Hello")]);
  expect(text.body.choices[0]).toMatchObject({
    message: { content: "Be brief. | Hello" },
    finish_reason: "stop",
  });
  const call = await complete(base, [system, user('CALL facts {"n":3}')], { tools });
  expect(call.body.choices[0]).toMatchObject({
    message: { tool_calls: [{ function: { name: "facts", arguments: '{"n":3}' } }] },
    finish_reason: "tool_calls",
  });
  // more than one message: the whole conversation, in order
  const later = await complete(base, [
    user("One"),
    { role: "assistant", content: "Two" },
    user("Three"),
  ]);
  expect(later.body.choices[0].message.content).toMatch(/One[\s\S]*Two[\s\S]*Three/);
  // neither a command to the CLI nor a file of this machine
  const command = await complete(base, [user("/context")]);
  expect(command.body.choices[0].message.content).toMatch(/\| The conversation so far/);
  const file = await complete(base, [user("ENV")]);
  expect(file.body.choices[0].message.content).toBe("attachments off");
  expect(await complete(base, [user("FAIL")])).toMatchObject({
    status: 401,
    body: { error: { message: "Not signed in" } },
  });
});

test("the budget stops it, and a program that is not there says so", async () => {
  const { base, spent } = await serve({ command: STAND_IN, budget: 1, atOnce: 1 });
  const all = await Promise.all([1, 2, 3].map((n) => complete(base, [user(`${n}`)])));
  expect(all.map((r) => r.status)).toEqual([200, 200, 400]);
  expect(all[2]?.body.error.message).toContain("budget of $1");
  expect(spent).toEqual({ requests: 2, dollars: 1 });
  served?.close();
  const none = await serve({ command: ["no-such-program"] });
  expect((await complete(none.base, [user("Hello")])).body.error.message).toContain(
    "did not start",
  );
});

test("a web page cannot spend with it", async () => {
  const { base, spent } = await serve({ command: STAND_IN });
  const { port } = new URL(base);
  const status = (headers: Record<string, string>) =>
    new Promise((done, failed) =>
      request({ host: "127.0.0.1", port, path: "/v1/chat/completions", method: "POST", headers })
        .on("response", (res) => done(res.resume().statusCode))
        .on("error", failed)
        .end(JSON.stringify({ messages: [user("Hello")] })),
    );
  expect(await status({ origin: "https://a.example", "content-type": "text/plain" })).toBe(403);
  // a name of the page's own that leads to this machine
  expect(await status({ host: `a.example:${port}` })).toBe(403);
  expect(spent.requests).toBe(0);
  expect(await status({})).toBe(200);
});

/** The chat application, its owner's model at `base`. */
async function application(base: string) {
  const RT = "alice/chat";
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
  const run = async (command: { id: string }, args: object = {}): Promise<Json> =>
    (await call("run", command.id, args)).value;
  await run(SetProviderKey, { key: "not-a-real-key" });
  for (const [key, value] of Object.entries({
    provider: "openai",
    endpoint: base,
    model: "claude",
  }))
    await run(SetSetting, { key: `system.agents/${key}`, value, scope: "user" });
  return {
    run,
    write: (path: string, text: string) =>
      run(WriteFile, { uri: `resource://notes/${path}`, text }),
    read: async (path: string): Promise<string> =>
      (await run(ReadFile, { uri: `resource://notes/${path}` })).text,
  };
}

test("the wiki asks it as it asks any provider", async () => {
  const { base, spent } = await serve({ command: STAND_IN });
  const { run, write } = await application(base);
  await write("guide/sky.md", "# Sky\nThe sky is blue because of Rayleigh scattering.\n");
  const answer = await run(Ask, { question: "Why is the sky blue?" });
  expect(answer.mode).toBe("model");
  expect(answer.text).toContain("Why is the sky blue?");
  expect(spent.requests).toBe(1);
});

test.runIf(process.env.CLAUDE_CLI)(
  "the real CLI writes a site whose statements stand in its files",
  async () => {
    const { base, spent } = await serve({ model: process.env.CLAUDE_MODEL });
    const { run, write, read } = await application(base);
    await write(
      "src/contract.md",
      "# Contract\n\nThe budget agreed is 1200 euros.\nThe roof is red.\n",
    );
    await write("src/bank.txt", "Payments of 300 euros in May.\nPayments of 500 euros in June.\n");
    await write(
      "about/contents.md",
      "---\nsources: [src/**]\n---\n# The works\n\n- [Budget](budget.md): what was agreed\n  - Payments\n",
    );
    const { job } = await run(WriteSite, { uri: "resource://notes/about" });
    let state: Json;
    do {
      await new Promise((r) => setTimeout(r, 500));
      state = await run(GetJob, { job });
    } while (state.ended === undefined);
    expect(state.output?.written, state.log.map((l: Json) => l.text).join("\n")).toBe(1);
    const page = await read("about/budget.md");
    console.log(page, await read("about/verification.md"), spent);
    // what the files say, each number linked to its words
    expect(page).toMatch(/1[,. ]?200/);
    expect(page).toContain("../src/contract.md");
    expect(page).toContain("../src/bank.txt");
  },
  15 * 60_000,
);
