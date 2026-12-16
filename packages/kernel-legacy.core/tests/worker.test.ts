// The kernel's Worker part (statewalker-root#735) in Node, over a stand-in for `cloudflare:workers`:
// what a fragment's entrypoint and the ingress refuse. The path through a real runtime is seam 2
// (apps/notes, tests/app-runtime.cellb-node.test.ts).

import { describe, expect, it } from "vitest";
import {
  ENVELOPE_HEADER,
  type Envelope,
  forwardedUrl,
  INSTANCE_HEADER,
  isAppRuntimeId,
  parseInstanceName,
  runtimePathOf,
  serveFragment,
  serveIngress,
} from "../src/worker.js";

const NOTES = "org.statewalker.notes";
const NAME = `john-smith/notes/${NOTES}`;
const ENVELOPE: Envelope = { appRuntime: "john-smith/notes", principal: null, role: null };

class NotesInstance {
  add(envelope: Envelope, text: string) {
    return { envelope, text };
  }
  _internal() {
    return "internal";
  }
  async fetch(request: Request) {
    return Response.json({
      url: request.url,
      method: request.method,
      body: await request.text(),
      instance: request.headers.get(INSTANCE_HEADER),
      envelope: JSON.parse(request.headers.get(ENVELOPE_HEADER) ?? "null"),
      other: request.headers.get("x-other"),
    });
  }
}

/** A request forwarded by an app runtime: the instance name and the envelope in its headers. */
function forwarded(name: string | null, envelope: unknown, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  if (name !== null) headers.set(INSTANCE_HEADER, name);
  if (envelope !== undefined) headers.set(ENVELOPE_HEADER, JSON.stringify(envelope));
  return new Request("http://fragment/_lunora/rpc?x=1", { ...init, headers });
}

/** The entrypoint over a namespace that records which objects were asked for. */
function entrypoint() {
  const asked: string[] = [];
  const env = {
    FRAGMENT: {
      getByName: (name: string) => {
        asked.push(name);
        return new NotesInstance();
      },
    },
  };
  const Entrypoint = serveFragment(NotesInstance, { id: NOTES });
  return { asked, api: new Entrypoint({} as never, env as never) };
}

describe("serveFragment", () => {
  it("calls the method on the instance the name gives, the envelope first", async () => {
    const { asked, api } = entrypoint();
    const extra = { ...ENVELOPE, principal: "john", role: "owner", secret: "x" } as Envelope;
    expect(await api.invoke(NAME, extra, "add", ["buy milk"])).toEqual({
      envelope: { appRuntime: "john-smith/notes", principal: "john", role: "owner" },
      text: "buy milk",
    });
    expect(asked).toEqual([NAME]);
  });

  it("refuses an instance of another fragment or another app runtime", async () => {
    const { asked, api } = entrypoint();
    await expect(
      api.invoke("john-smith/notes/org.statewalker.files", ENVELOPE, "add", []),
    ).rejects.toThrow(/not an instance/);
    await expect(api.invoke(`jane-doe/notes/${NOTES}`, ENVELOPE, "add", [])).rejects.toThrow(
      /not an instance/,
    );
    await expect(api.invoke(NAME, { appRuntime: "../x" } as never, "add", [])).rejects.toThrow(
      /no app runtime/,
    );
    await expect(api.invoke(NAME, undefined as never, "add", [])).rejects.toThrow(/no app runtime/);
    expect(asked).toEqual([]);
  });

  it("calls only the instance's public methods, not its handlers", async () => {
    const { asked, api } = entrypoint();
    for (const method of ["fetch", "_internal", "constructor", "toString", "missing"]) {
      await expect(api.invoke(NAME, ENVELOPE, method, [])).rejects.toThrow(/no method/);
    }
    await expect(api.invoke(NAME, ENVELOPE, "add", "x" as never)).rejects.toThrow(/not an array/);
    expect(asked).toEqual([]);
  });

  it("forwards a request to the instance the name gives, with the envelope it checked", async () => {
    const { asked, api } = entrypoint();
    const extra = { ...ENVELOPE, principal: "john", role: "owner", secret: "x" };
    const res = await api.fetch(
      forwarded(NAME, extra, { method: "POST", body: "{}", headers: { "x-other": "kept" } }),
    );
    expect(await res.json()).toEqual({
      url: "http://fragment/_lunora/rpc?x=1",
      method: "POST",
      body: "{}",
      instance: null,
      envelope: { appRuntime: "john-smith/notes", principal: "john", role: "owner" },
      other: "kept",
    });
    expect(asked).toEqual([NAME]);
  });

  it("keeps an empty path segment a path: `//host/x` never becomes the forwarded URL's host", () => {
    // What the app runtime object does to /runtimes/<u>/<n>/fragments/<id>//evil.com/x?q=1.
    const url = new URL(
      "http://localhost/runtimes/a/b/fragments/org.statewalker.notes//evil.com/x?q=1",
    );
    expect(forwardedUrl(url, ["", "evil.com", "x"]).href).toBe("http://localhost//evil.com/x?q=1");
    expect(forwardedUrl(url, ["_lunora", "rpc"]).href).toBe("http://localhost/_lunora/rpc?q=1");
    expect(forwardedUrl(url, []).href).toBe("http://localhost/?q=1");
  });

  it("answers 404 to a request that names no instance of its own", async () => {
    const { asked, api } = entrypoint();
    for (const request of [
      new Request("http://fragment/notes"),
      forwarded(null, ENVELOPE),
      forwarded(NAME, undefined),
      forwarded(NAME, { appRuntime: "../x" }),
      forwarded("john-smith/notes/org.statewalker.files", ENVELOPE),
      forwarded(`jane-doe/notes/${NOTES}`, ENVELOPE),
    ]) {
      expect((await api.fetch(request)).status).toBe(404);
    }
    const garbled = forwarded(NAME, undefined);
    garbled.headers.set(ENVELOPE_HEADER, "{not json");
    expect((await api.fetch(garbled)).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it("refuses an id that is not a fragment id", () => {
    expect(() => serveFragment(NotesInstance, { id: "Notes/x" })).toThrow(/not a fragment id/);
  });
});

describe("app runtime and instance names", () => {
  it("reads <user>/<name> and the rest from /runtimes/…, decoded", () => {
    expect(runtimePathOf("/runtimes/john-smith/notes")).toEqual({
      id: "john-smith/notes",
      rest: "",
    });
    expect(runtimePathOf("/runtimes/john%20smith/notes/commands/a%2Fb")).toEqual({
      id: "john smith/notes",
      rest: "/commands/a%2Fb",
    });
    expect(runtimePathOf("/app/runtimes/j/n/attach", "/app/")).toEqual({
      id: "j/n",
      rest: "/attach",
    });
    for (const path of [
      "/runtimes/john-smith",
      "/runtimes//notes",
      "/runtimes/%2E%2E/notes",
      "/runtimes/a%2Fb/notes",
      "/runtimes/%E0/notes",
      "/fragments/org.statewalker.notes/notes",
    ]) {
      expect([path, runtimePathOf(path)]).toEqual([path, undefined]);
    }
  });

  it("splits an instance name into its app runtime and fragment", () => {
    expect(parseInstanceName(NAME)).toEqual({ appRuntime: "john-smith/notes", fragmentId: NOTES });
    expect(parseInstanceName("john-smith/notes")).toBeUndefined();
    expect(parseInstanceName(`john-smith/../${NOTES}`)).toBeUndefined();
    expect(parseInstanceName("a/b/Not-An-Id")).toBeUndefined();
    expect(isAppRuntimeId("a/b")).toBe(true);
    expect(isAppRuntimeId("a/b/c")).toBe(false);
  });
});

describe("serveIngress", () => {
  it("sends /runtimes/<user>/<name>/… unchanged to that app runtime, and nothing else", async () => {
    const seen: [string, string][] = [];
    const env = {
      APP_RUNTIME: {
        getByName: (name: string) => ({
          fetch: async (request: Request) => {
            seen.push([name, request.url]);
            return new Response("ok");
          },
        }),
      },
    };
    const ingress = serveIngress();
    const url = "http://host/runtimes/john-smith/notes/attach?x=1";
    expect((await ingress.fetch(new Request(url), env)).status).toBe(200);
    expect(seen).toEqual([["john-smith/notes", url]]);
    for (const path of ["/", `/fragments/${NOTES}/notes`, "/runtimes/john-smith"]) {
      expect((await ingress.fetch(new Request(`http://host${path}`), env)).status).toBe(404);
    }
    expect((await ingress.fetch(new Request(url), {})).status).toBe(404);
    expect(seen).toHaveLength(1);
  });
});
