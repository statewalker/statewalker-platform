// The code studio's agent turn on every host that runs statewalker-ai's harness
// (statewalker/statewalker-root#942): CellB on Node and on Bun, workerd, Cloudflare (`wrangler dev`)
// and CellB in a page. The owner keeps the model's key in her vault and names the model in her own
// settings; the model is statewalker-ai's scripted model, served by this test as an
// OpenAI-compatible endpoint (`CALL <tool> <args>` calls a tool, then it answers "RESULT: …").
// With writes allowed, the agent edits a project's module through system.files' write command, after
// git's checkpoint of the mount. Run as it is, on CellB on Node and workerd; `AGENTS_HOSTS` names
// others (CI's `apps` matrix runs Bun, the page and Cloudflare).

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { createVault, vaultAgent } from "@statewalker/core.page.browser/vault";
import { type Host, type HostRun, runOnHost } from "@statewalker/devkit.app-shell.node/hosts";
import { Send } from "@statewalker/fragment.assistant/api";
import { ListCheckpoints } from "@statewalker/fragment.git/api";
import { ID as AGENTS, GetAgentsStatus, SetProviderKey } from "@statewalker/system.agents/api";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { codeStudioApp } from "../application.ts";
import { app } from "../scripts/build.ts";
import { FILES, GREET, PROJECT, RT } from "../scripts/code-studio.ts";

// biome-ignore lint/suspicious/noExplicitAny: the runtime's answers, as JSON
type Json = any;

const KEY = "owner-model-key-7c1d";
const PASSWORD = "correct horse";
const HOSTS = (process.env.AGENTS_HOSTS ?? "cellb,workerd").split(",") as Host[];

let model: ScriptedModel;
let endpoint: { server: Server; base: string };

beforeAll(async () => {
  model = scriptedModel();
  const server = createServer(async (req, res) => {
    // CellB in a page reaches the model from the page's origin
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    };
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const response = await model.fetch(
      new Request(`http://127.0.0.1${req.url ?? "/"}`, {
        method: req.method,
        headers: Object.entries(req.headers).flatMap(([k, v]) =>
          typeof v === "string" ? [[k, v] as [string, string]] : [],
        ),
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
    );
    res.writeHead(response.status, { ...Object.fromEntries(response.headers), ...cors });
    if (response.body) for await (const c of response.body) res.write(c);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  endpoint = { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
});

afterAll(() => {
  endpoint?.server.close();
});

const tool = (id: string) => id.replace(/[^A-Za-z0-9_-]+/g, "_");
const call = (id: string, args: object = {}) => `CALL ${tool(id)} ${JSON.stringify(args)}`;

test.each(HOSTS)(
  "%s: an agent edits a project after a checkpoint, on the harness",
  async (host) => {
    await runOnHost(app, host, async (h: HostRun) => {
      await h.api("runtime", RT, "create", {
        id: RT,
        owner: "alice",
        application: codeStudioApp.id,
      });
      const run = (token: { id: string }, args: object = {}) =>
        h.api("runtime", RT, "run", token.id, args) as Promise<Json>;
      expect(await run(GetAgentsStatus)).toMatchObject({ available: true });

      // the owner's model: her vault's key (a page holding her password), her own settings
      const { header } = await createVault(PASSWORD);
      await h.api("profile", "alice", "vaultCreate", header);
      servePageFiles(
        (await h.connect(RT, "storage")) as never,
        async () => {
          throw new Error("no storages here");
        },
        vaultAgent(async () => PASSWORD),
      );
      await run(SetProviderKey, { key: KEY });
      for (const [key, value] of Object.entries({
        provider: "openai",
        endpoint: `${endpoint.base}/v1`,
        model: "scripted-model",
      }))
        await run(SetSetting, { key: `${AGENTS}/${key}`, value, scope: "user" });
      await run(SetSetting, {
        key: "org.statewalker.assistant/policy-write",
        value: "allow",
        scope: "user",
      });

      // the web app's project
      for (const [path, text] of Object.entries(FILES))
        await run(WriteFile, { uri: `${PROJECT}/${path}`, text });

      // the agent's write, through system.files' command, after a checkpoint of the mount
      const MOUNT = "resource://notes";
      const before = (await run(ListCheckpoints, { project: MOUNT })).checkpoints.length;
      const agentText = FILES["src/greet.ts"]?.replace("Hello", "Hi") ?? "";
      const { events } = await run(Send, {
        text: call(WriteFile.id, { uri: GREET, text: agentText }),
      });
      const said = events.map((e: Json) => `${e.role}: ${e.text}`);
      expect(said.at(-1)).toMatch(/^agent: RESULT: /);
      expect((await run(ReadFile, { uri: GREET })).text).toBe(agentText);
      const { checkpoints } = await run(ListCheckpoints, { project: MOUNT });
      expect(checkpoints).toHaveLength(before + 1);
      expect(checkpoints[0].message).toMatch(/Before an agent run/);
    });
  },
  600_000,
);
