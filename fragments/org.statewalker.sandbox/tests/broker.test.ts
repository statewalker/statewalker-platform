// The broker's port protocol (statewalker/statewalker-root#848, S3 and S4; apps/sandbox's
// broker.test.ts, ported). The test holds the sandbox's end of a MessageChannel, through the
// runtime's client and as a raw port. Behind the broker, a fake app runtime decides every call with
// core.sdk/access's real authorizer on the token the broker narrowed: the narrowing is what lets a
// command through, and a revoked token is refused.

import type { AuthError } from "@statewalker/core.sdk/access";

import {
  attenuate,
  authorize,
  hex,
  issueToken,
  revocationId,
} from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { describe, expect, it } from "vitest";
import { createSandboxBroker } from "../client/broker.js";
import { connectBroker } from "../client/broker-client.js";

const keys = generateKeypair();
const PUBLIC = hex(keys.publicKey);
const NOTES = "org.statewalker.notes";

/** An app runtime with a few files and the notes' commands, deciding each call on its token. */
function fakeRuntime() {
  const session = issueToken(hex(keys.secretKey), "alice");
  const revoked: string[] = [];
  const files = new Map<string, string>([
    ["resource://notes/demo/hello.txt", "hello"],
    ["resource://notes/demo/sub/a.md", "# A"],
    ["resource://notes/secret.md", "the code is 42"],
  ]);
  const commands: Record<string, (args: Partial<Record<string, string>>) => unknown> = {
    [`${NOTES}/list`]: () => ({ notes: [{ id: "n1", text: "buy bread" }] }),
    [`${NOTES}/add`]: ({ text }) => ({ id: "n2", text }),
    "system.files/read": ({ uri = "" }) => {
      const text = files.get(uri);
      if (text === undefined)
        throw Object.assign(new Error(`${uri}: no such file`), { status: 404 });
      return { text, mimeType: "text/plain", size: text.length };
    },
    "system.files/write": ({ uri = "", text = "" }) => {
      files.set(uri, text);
      return { uri, size: text.length };
    },
    "system.files/list": ({ uri = "" }) => ({
      entries: [...files.keys()]
        .filter((u) => u.startsWith(`${uri}/`))
        .map((u) => u.slice(uri.length + 1).split("/"))
        .map((parts) => ({ name: parts[0], kind: parts.length > 1 ? "directory" : "file" }))
        .filter((e, i, all) => all.findIndex((o) => o.name === e.name) === i),
    }),
    "system.fragments/install": () => "installed",
  };
  const narrowings: string[] = [];
  const narrow = async (code: string, params?: Readonly<Record<string, string>>) => {
    narrowings.push(code);
    const token = attenuate(session, code, params);
    return {
      async run(command: string, args?: unknown) {
        try {
          authorize(token, PUBLIC, {
            runtime: "alice/sandbox",
            owner: "alice",
            operation: "run",
            needs: "read",
            command: { id: command, access: "read", expose: ["agent"] },
            rights: {},
            revoked,
          });
        } catch (error) {
          throw Object.assign(new Error((error as AuthError).message), {
            status: (error as AuthError).status,
          });
        }
        const handler = commands[command];
        if (!handler) throw Object.assign(new Error(`no command ${command}`), { status: 404 });
        return handler((args ?? {}) as Record<string, string>);
      },
      async revoke() {
        revoked.push(revocationId(token, PUBLIC));
      },
    };
  };
  return { narrow, revoked, files, narrowings };
}

function open(fetch?: typeof globalThis.fetch) {
  const runtime = fakeRuntime();
  const broker = createSandboxBroker({ id: "0123456789abcdef", narrow: runtime.narrow, fetch });
  const channel = new MessageChannel();
  broker.serve(channel.port1);
  const client = connectBroker(channel.port2);
  return { ...runtime, broker, client, port: channel.port2 };
}

describe("the grant", () => {
  it("is empty by default, and narrows a token to nothing", async () => {
    const { broker, narrowings } = open();
    expect(broker.grant()).toEqual({ commands: [], network: [] });
    expect(narrowings).toEqual(['check if operation("run"), command($c), granted($c);']);
  });

  it("is checked whole: a refused part keeps the old grant", async () => {
    const { broker } = open();
    await broker.setGrant({ commands: [`${NOTES}/list`], network: [] });
    await expect(
      broker.setGrant({ commands: [`${NOTES}/add`], network: ["ftp://x.org"] }),
    ).rejects.toThrow(/origin/);
    expect(broker.grant().commands).toEqual([`${NOTES}/list`]);
  });
});

describe("commands", () => {
  it("refuses every command while nothing is granted: the runtime refuses the token", async () => {
    const { client } = open();
    await expect(client.call(`${NOTES}/list`, {})).rejects.toMatchObject({ code: "forbidden" });
    await expect(client.call(`${NOTES}/add`, { text: "x" })).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("passes a granted command and refuses the others", async () => {
    const { broker, client } = open();
    await broker.setGrant({ commands: [`${NOTES}/list`], network: [] });
    await expect(client.call(`${NOTES}/list`, {})).resolves.toEqual({
      notes: [{ id: "n1", text: "buy bread" }],
    });
    await expect(client.call(`${NOTES}/add`, { text: "x" })).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("re-issues the token on every change and revokes the old one", async () => {
    const { broker, client, revoked } = open();
    await broker.setGrant({ commands: [`${NOTES}/list`], network: [] });
    expect(revoked).toHaveLength(1); // the empty grant's token
    await broker.setGrant({ commands: [], network: [] });
    expect(revoked).toHaveLength(2);
    await expect(client.call(`${NOTES}/list`, {})).rejects.toMatchObject({ code: "forbidden" });
  });

  it("never grants a system fragment's command, nor calls one", async () => {
    const { broker, client } = open();
    for (const command of [
      "system.fragments/install",
      "system.profile/read-secret",
      "system.security/issue",
      "org.statewalker.sandbox/set-grant",
    ])
      await expect(broker.setGrant({ commands: [command], network: [] })).rejects.toThrow(
        /never granted/,
      );
    // the files commands, which a folder grants the broker, never go through `call`
    await broker.setGrant({ folder: "resource://notes/demo", commands: [], network: [] });
    for (const command of ["system.files/read", "system.fragments/install"])
      await expect(
        client.call(command, { uri: "resource://notes/secret.md" }),
      ).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("the folder", () => {
  it("refuses every file operation while no folder is granted", async () => {
    const { client } = open();
    await expect(client.readFile("hello.txt")).rejects.toMatchObject({ code: "forbidden" });
    await expect(client.listFiles("/")).rejects.toMatchObject({ code: "forbidden" });
    await expect(client.writeFile("x.txt", "x")).rejects.toMatchObject({ code: "forbidden" });
  });

  it("reads, lists and writes inside the granted folder, its root being the sandbox's /", async () => {
    const { broker, client, files } = open();
    await broker.setGrant({ folder: "resource://notes/demo", commands: [], network: [] });
    await expect(client.readFile("/hello.txt")).resolves.toBe("hello");
    await expect(client.listFiles("/")).resolves.toEqual([
      { name: "hello.txt", kind: "file" },
      { name: "sub", kind: "directory" },
    ]);
    await client.writeFile("sub/b.md", "# B");
    expect(files.get("resource://notes/demo/sub/b.md")).toBe("# B");
    await expect(client.readFile("missing.txt")).rejects.toMatchObject({ code: "not-found" });
  });

  it("refuses paths that leave the folder", async () => {
    const { broker, client, files } = open();
    await broker.setGrant({ folder: "resource://notes/demo", commands: [], network: [] });
    for (const path of ["../secret.md", "/../secret.md", "sub/../../secret.md", "..\\secret.md"])
      await expect(client.readFile(path), path).rejects.toMatchObject({ code: "forbidden" });
    // encoded dot segments are literal names inside the folder, never the parent (gate of #303)
    for (const path of ["%2e%2e/secret.md", "..%2fsecret.md", ".%2E/secret.md"])
      await expect(client.readFile(path), path).rejects.toMatchObject({ code: "not-found" });
    await client.writeFile("%2e%2e/pwned.txt", "x");
    expect(files.get("resource://notes/pwned.txt")).toBeUndefined();
    expect(files.get("resource://notes/demo/%252e%252e/pwned.txt")).toBe("x");
  });
});

describe("the network", () => {
  const seen: { url: string; init?: RequestInit }[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    seen.push({ url, init });
    return new Response("ok", { status: 200, headers: { "x-from": "api" } });
  }) as typeof globalThis.fetch;

  it("refuses every request while no origin is granted", async () => {
    const { client } = open(fetch);
    await expect(client.fetch("https://api.example.org/data")).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("proxies requests to granted origins only, without credentials or redirects", async () => {
    seen.length = 0;
    const { broker, client } = open(fetch);
    await broker.setGrant({ commands: [], network: ["https://api.example.org"] });
    const body = new TextEncoder().encode("hi").buffer as ArrayBuffer;
    const answer = await client.fetch("https://api.example.org/data", { method: "POST", body });
    expect(answer.status).toBe(200);
    expect(new TextDecoder().decode(answer.body)).toBe("ok");
    expect(seen[0]?.init).toMatchObject({ method: "POST", credentials: "omit", redirect: "error" });
    for (const url of [
      "https://other.example.org/",
      "http://api.example.org/data",
      "https://api.example.org:8443/",
      "file:///etc/passwd",
      "not a url",
    ])
      await expect(client.fetch(url), url).rejects.toMatchObject({ code: "forbidden" });
    expect(seen).toHaveLength(1);
  });
});

describe("what the sandbox sends on the raw port", () => {
  /** One request on the raw port, its reply. */
  function raw(port: MessagePort, message: unknown) {
    return new Promise<{ id: unknown; error?: { code: string } }>((resolve) => {
      const listener = (event: MessageEvent) => {
        port.removeEventListener("message", listener);
        resolve(event.data);
      };
      port.addEventListener("message", listener);
      port.start();
      port.postMessage(message);
    });
  }

  it("refuses unknown operations: there is no install and no secret to ask for", async () => {
    const { port } = open();
    for (const op of ["install", "secret", "vault", "issue", "__proto__", "constructor"])
      await expect(raw(port, { id: 7, op })).resolves.toMatchObject({
        id: 7,
        error: { code: "unknown-operation" },
      });
  });

  it("refuses malformed requests", async () => {
    const { broker, port } = open();
    await broker.setGrant({
      folder: "resource://notes/demo",
      commands: [`${NOTES}/list`],
      network: [],
    });
    await expect(raw(port, { id: 1, op: "call", command: 42 })).resolves.toMatchObject({
      error: { code: "bad-request" },
    });
    await expect(raw(port, { id: 2, op: "files.read", path: {} })).resolves.toMatchObject({
      error: { code: "bad-request" },
    });
    await expect(raw(port, null)).resolves.toMatchObject({ error: { code: "bad-request" } });
  });
});

describe("closing", () => {
  it("revokes the token and refuses everything after", async () => {
    const { broker, client, revoked } = open();
    await broker.setGrant({ commands: [`${NOTES}/list`], network: [] });
    await broker.close();
    expect(revoked).toHaveLength(2);
    await expect(client.call(`${NOTES}/list`, {})).rejects.toMatchObject({ code: "forbidden" });
    await expect(broker.setGrant({ commands: [], network: [] })).rejects.toThrow(/closed/);
  });
});
