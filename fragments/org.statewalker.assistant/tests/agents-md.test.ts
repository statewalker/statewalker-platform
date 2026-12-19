// A project's AGENTS.md in a session's instructions (statewalker-platform#389): with the files
// fragment, each project's AGENTS.md the turn's agent may read reaches the provider as a system
// message, after the agent plugins'; a project without one adds none, and one the agent's path
// rules hide is not read.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { testApplication } from "@statewalker/core.host.node/testing";
import { vaultAgent } from "@statewalker/core.page.browser/vault";
import modelProxy from "@statewalker/fragment.model-proxy";
import { SetProviderKey } from "@statewalker/fragment.model-proxy/api";
import files from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { afterEach, expect, test } from "vitest";
import { Send } from "../src/api.js";
import assistant from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: requests are JSON
type Json = any;
const servers: { close(): void }[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

/** A provider in the step format that answers "ok" and keeps what it was sent. */
async function provider() {
  const seen: Json[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    seen.push(JSON.parse(Buffer.concat(chunks).toString() || "{}"));
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ text: "ok" }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/next`, seen };
}

async function app(url: string) {
  const a = await testApplication([files, l10n, workbench, modelProxy, assistant], {
    owner: "alice",
  });
  servePageFiles(
    a.host.connect(a.runtime, "storage") as never,
    async () => new MemFilesApi(),
    vaultAgent(async () => "pw"),
  );
  await a.run(SetProviderKey, { key: "not-a-real-key" });
  await a.run(SetSetting, {
    key: "org.statewalker.model-proxy/endpoint",
    value: url,
    scope: "user",
  });
  const project = async (name: string, agentsMd?: string) => {
    await a.run(WriteFile, {
      uri: `resource://notes/${name}/.project/manifest.json`,
      text: JSON.stringify({ name }),
    });
    if (agentsMd !== undefined)
      await a.run(WriteFile, { uri: `resource://notes/${name}/AGENTS.md`, text: agentsMd });
  };
  return { a, project };
}

const systemOf = (body: Json) =>
  (body.messages as { role: string; text: string }[])
    .filter((m) => m.role === "system")
    .map((m) => m.text);

test("each project's AGENTS.md reaches the provider as instructions; none without one", async () => {
  const p = await provider();
  const { a, project } = await app(p.url);
  await project("site", "Use tabs. Run `pnpm test` before you finish.");
  await project("plain");
  await a.run(Send, { text: "hello" });
  const system = systemOf(p.seen[0]);
  expect(system).toHaveLength(1);
  expect(system[0]).toContain('The instructions of the project "site"');
  expect(system[0]).toContain("resource://notes/site/AGENTS.md");
  expect(system[0]).toContain("Use tabs. Run `pnpm test` before you finish.");
  a.sleep();
});

test("an AGENTS.md the agent's path rules hide is not read", async () => {
  const p = await provider();
  const { a, project } = await app(p.url);
  await project("site", "Secret instructions.");
  await a.call("setRules", [{ path: "resource://notes/site", mode: "hidden", agent: true }]);
  await a.run(Send, { text: "hello" });
  expect(JSON.stringify(p.seen[0])).not.toContain("Secret instructions.");
  a.sleep();
});
