// The chat application end to end (statewalker/statewalker-platform#313, #762 step 6): sandclaw's
// chat-mini on the platform. The files, the explorer and the viewers, agent sessions (the chat
// fragment, their turns run by the assistant through the model proxy) and the wikis, which the
// agent is told about and searches.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { localHost } from "@statewalker/core.host.node";
import { vaultAgent } from "@statewalker/core.page.browser/vault";
import { NewSession, SendMessage } from "@statewalker/fragment.chat/api";
import { SetProviderKey } from "@statewalker/fragment.model-proxy/api";
import { WriteFile } from "@statewalker/system.files/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { afterEach, expect, test } from "vitest";
import { chatApp } from "../application.ts";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const RT = "alice/chat";

const servers: { close(): void }[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

test("the chat application is the files app's fragments but the editors, plus chat, the wiki and its search", () => {
  expect(chatApp.id).toBe("org.statewalker.app.chat");
  expect(chatApp.fragments).toEqual([
    "system.files",
    "system.l10n",
    "system.workbench",
    "system.explorer",
    "org.statewalker.markdown",
    "org.statewalker.image",
    "org.statewalker.pdf",
    "org.statewalker.assistant",
    "org.statewalker.model-proxy",
    "org.statewalker.chat",
    "org.statewalker.search",
    "org.statewalker.wiki",
  ]);
  expect(catalog.applications.get(chatApp.id)).toBe(chatApp);
  for (const id of chatApp.fragments) expect(catalog.fragments.has(id), id).toBe(true);
  for (const sidecar of [
    "org.statewalker.chat.l10n",
    "org.statewalker.search.l10n",
    "org.statewalker.wiki.l10n",
  ])
    expect(catalog.fragments.has(sidecar), sidecar).toBe(true);
});

test("a chat's agent, on the user's provider, is told about the wikis and searches them", async () => {
  const seen: Json[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    seen.push(body);
    res.writeHead(200, { "content-type": "application/json" });
    // it searches, then, seeing the search's result, answers (statewalker-platform#389)
    res.end(
      JSON.stringify(
        body.messages.at(-1)?.role === "result"
          ? { text: "Rayleigh scattering [[/sky.md#sky]]." }
          : {
              text: "Let me look that up.",
              toolCalls: [{ name: "org.statewalker.wiki/search", args: { query: "rayleigh" } }],
            },
      ),
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/step`;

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
    return json.value;
  };
  const run = (command: { id: string }, args: object = {}) => call("run", command.id, args);
  await call("create", { id: RT, owner: "alice", application: chatApp.id });
  servePageFiles(
    h.connect(RT, "storage") as never,
    async () => new MemFilesApi(),
    vaultAgent(async () => "pw"),
  );
  await run(WriteFile, {
    uri: "resource://notes/physics/sky.md",
    text: "# Sky\nThe sky is blue because of Rayleigh scattering.",
  });
  await run(SetProviderKey, { key: "not-a-real-provider-key" });
  await run(SetSetting, {
    key: "org.statewalker.model-proxy/endpoint",
    value: endpoint,
    scope: "user",
  });

  const { id } = await run(NewSession);
  const { events } = await run(SendMessage, { id, text: "Why is the sky blue?" });
  // the step: the wiki's instructions among the system messages, its tools offered
  const step = seen[0];
  const system = step.messages.filter((m: Json) => m.role === "system").map((m: Json) => m.text);
  expect(system.join("\n")).toContain("org.statewalker.wiki/search");
  expect(step.tools.map((t: Json) => t.name)).toEqual(
    expect.arrayContaining(["org.statewalker.wiki/search", "org.statewalker.wiki/ask"]),
  );
  expect(step.messages.at(-1)).toEqual({ role: "user", text: "Why is the sky blue?" });
  // the agent's search ran (a read: allowed) and found the cited section
  expect(events.map((e: Json) => e.role)).toEqual(["user", "agent", "tool", "agent", "agent"]);
  expect(events[3].text).toContain("[[/sky.md#sky]]");
  // the provider saw the search's result and answered from it
  expect(seen).toHaveLength(2);
  expect(seen[1].messages.at(-1)).toEqual({ role: "result", text: events[3].text });
  expect(events[4].text).toBe("Rayleigh scattering [[/sky.md#sky]].");
});
