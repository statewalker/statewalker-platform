// A site written from files by a real model, only when asked for: MODEL_ENDPOINT is the address of an
// OpenAI-compatible endpoint, such as the Claude CLI's (README, "With the Claude CLI as the model").

import { servePageFiles } from "@statewalker/core.host/page";
import { localHost } from "@statewalker/core.host.node";
import { vaultAgent } from "@statewalker/core.shell.browser/vault";
import { WriteSite } from "@statewalker/fragment.sites/api";
import { SetProviderKey } from "@statewalker/system.agents/api";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { GetJob } from "@statewalker/system.jobs/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

/** The chat application, its owner's model at `endpoint`. */
async function application(endpoint: string) {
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
  await run(SetProviderKey, { key: process.env.MODEL_KEY ?? "local-claude-cli-key" });
  for (const [key, value] of Object.entries({
    provider: "openai",
    endpoint,
    model: process.env.MODEL ?? "sonnet",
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

const endpoint = process.env.MODEL_ENDPOINT ?? "";
test.runIf(endpoint)(
  "a real model writes a site whose statements stand in its files",
  async () => {
    const { run, write, read } = await application(endpoint);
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
    console.log(page, await read("about/verification.md"));
    // what the files say, each number linked to its words
    expect(page).toMatch(/1[,. ]?200/);
    expect(page).toContain("../src/contract.md");
    expect(page).toContain("../src/bank.txt");
  },
  15 * 60_000,
);
