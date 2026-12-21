// What the agents scenario tests share: a local HTTP endpoint (the scripted model's), a member's
// calls of a runtime's public methods, and the owner's model set up (key in her vault, settings).

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { apiPath } from "@statewalker/core.app-runtime";
import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { createVault, vaultAgent } from "@statewalker/core.page.browser/vault";
import type { HostRun } from "@statewalker/devkit.app-shell.node/hosts";
import { SetSetting } from "@statewalker/system.workbench/api";
import { ID, SetProviderKey } from "../src/api.ts";

// biome-ignore lint/suspicious/noExplicitAny: the runtime's answers, as JSON
export type Json = any;

export const KEY = "owner-model-key-5f2a";
const PASSWORD = "correct horse";
export const SETTING = (key: string) => `${ID}/${key}`;

/** A local HTTP server answering with `fetch`, as a provider's endpoint is reached. */
export async function serve(
  fetch: (request: Request) => Promise<Response>,
): Promise<{ server: Server; base: string }> {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const response = await fetch(
      new Request(`http://127.0.0.1${req.url ?? "/"}`, {
        method: req.method,
        headers: Object.entries(req.headers).flatMap(([k, v]) =>
          typeof v === "string" ? [[k, v] as [string, string]] : [],
        ),
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) for await (const c of response.body) res.write(c);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

/** Runtime `rt`'s public methods as `user`, through the host's edge. */
export function as(h: HostRun, rt: string, user: string) {
  return async (method: string, ...args: unknown[]): Promise<Json> => {
    if (!h.edge) throw new Error("no edge");
    const res = await h.edge.fetch(
      new Request(`http://local${apiPath("runtime", method, rt)}`, {
        method: "POST",
        headers: { authorization: `Bearer ${await h.edge.login(user)}` },
        body: JSON.stringify({ name: rt, args }),
      }),
    );
    const body = (await res.json()) as {
      value?: unknown;
      error?: { code: string; message: string; data?: unknown };
    };
    if (body.error) throw new Error(body.error.message);
    return body.value;
  };
}

/** A command run as a member. */
export const run = (who: ReturnType<typeof as>, token: { id: string }, args: object = {}) =>
  who("run", token.id, args);

/** Alice's vault (sealed by a page holding her password), for runtime `rt`'s storage. */
export async function aliceVault(h: HostRun, rt: string) {
  const { header } = await createVault(PASSWORD);
  await h.api("profile", "alice", "vaultCreate", header).catch(() => {}); // made once per host
  servePageFiles(
    (await h.connect(rt, "storage")) as never,
    async () => {
      throw new Error("no storages here");
    },
    vaultAgent(async () => PASSWORD),
  );
}

/** The owner's model: the key in her vault, her own settings naming the endpoint. */
export async function ownerModel(h: HostRun, rt: string, base: string) {
  const alice = as(h, rt, "alice");
  await aliceVault(h, rt);
  await run(alice, SetProviderKey, { key: KEY });
  for (const [key, value] of Object.entries({
    provider: "openai",
    endpoint: `${base}/v1`,
    model: "scripted-model",
  }))
    await run(alice, SetSetting, { key: SETTING(key), value, scope: "user" });
}

export const texts = (events: Json[]) => events.map((e) => `${e.role}: ${e.text}`);
