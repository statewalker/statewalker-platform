// Client attach (statewalker/statewalker-root#739): a client attaches to a live app runtime
// through the edge, builds its own Workspace from the snapshot with the fragments' client halves,
// and hears `resource-changed` over its events connection. Markdown's client half provides
// `Outline` by proxying the runtime's read command; another client's write reaches this one as an
// event, and the outline it memoized recomputes.

import { localHost } from "@statewalker/core.host.node";
import {
  type AttachSnapshot,
  attachWorkspace,
  isRuntimeEvent,
  type RuntimeLink,
} from "@statewalker/core.kernel";
import type { ClientModule } from "@statewalker/core.kernel/client";
import { ID as MARKDOWN, Outline, OutlineOf } from "@statewalker/fragment.markdown/api";
import * as markdownClient from "@statewalker/fragment.markdown/client";
import { WriteFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

const RT = "alice/notes";
const NOTE = "resource://notes/plan.md";

/** The edge as a page reaches it, with `token`. */
function edgeLink(h: ReturnType<typeof localHost>, token: string) {
  const headers = { authorization: `Bearer ${token}` };
  const call = async (method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const reply = (await res.json()) as {
      value?: unknown;
      error?: { code: string; message: string; data?: unknown };
    };
    if (!res.ok) throw Object.assign(new Error(reply.error?.message), { status: res.status });
    return reply.value ?? undefined;
  };
  const contentUrl = (uri: string) =>
    `http://local/api/runtime/content?name=${encodeURIComponent(RT)}&uri=${encodeURIComponent(uri)}`;
  const link: RuntimeLink = {
    run: (command, args) => call("run", command, args),
    content: {
      async read(uri) {
        const res = await h.fetch(new Request(contentUrl(uri), { headers }));
        return res.status === 404 ? undefined : new Uint8Array(await res.arrayBuffer());
      },
      async write(uri, bytes) {
        await h.fetch(
          new Request(contentUrl(uri), {
            method: "PUT",
            body: bytes as Uint8Array<ArrayBuffer>,
            headers,
          }),
        );
      },
    },
  };
  return { call, link };
}

/** A client attached as `token`'s user: its workspace, and the events it heard. */
async function attach(h: ReturnType<typeof localHost>, token: string) {
  const { call, link } = edgeLink(h, token);
  const snapshot = (await call("attach")) as AttachSnapshot;
  // the page imports each `clients[].module` (scripts/build.ts); here, markdown's by its source
  const halves = snapshot.clients
    .filter((c) => c.id === MARKDOWN)
    .map((c) => ({ id: c.id, ...(markdownClient as ClientModule) }));
  const attached = attachWorkspace(snapshot, link, halves);
  const heard: string[] = [];
  const events = await h.connectWith(token, RT, "events");
  events.addEventListener("message", (e) => {
    const event = JSON.parse(String((e as MessageEvent).data));
    if (isRuntimeEvent(event)) {
      heard.push(event.uri);
      attached.apply(event);
    }
  });
  (events as MessagePort).start?.();
  return { ...attached, link, heard, call };
}

const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));

async function runtime() {
  const h = localHost(catalog);
  const alice = await h.login("alice");
  const { call, link } = edgeLink(h, alice);
  await call("create", { id: RT, owner: "alice", application: "org.statewalker.app.notes" });
  await link.run(WriteFile.id, { uri: NOTE, text: "# Plan\n\n## Monday\n" });
  return { h, alice };
}

test("attach: the snapshot names the mounts, commands and client halves", async () => {
  const { h, alice } = await runtime();
  const { call } = edgeLink(h, alice);
  const snapshot = (await call("attach")) as AttachSnapshot;
  expect(snapshot.id).toBe(RT);
  expect(snapshot.mounts).toContain("notes");
  expect(snapshot.commands).toContainEqual(
    expect.objectContaining({ id: OutlineOf.id, source: MARKDOWN, access: "read" }),
  );
  expect(snapshot.providers).toContainEqual(
    expect.objectContaining({ id: Outline.id, level: "resource", source: MARKDOWN }),
  );
  expect(snapshot.clients).toContainEqual(
    expect.objectContaining({ id: MARKDOWN, module: `fragments/${MARKDOWN}.js` }),
  );
  expect(JSON.stringify(snapshot)).not.toMatch(/Bearer|token/i);
});

test("a client half's adapter proxies a command of the live runtime", async () => {
  const { h, alice } = await runtime();
  const client = await attach(h, alice);
  const note = client.workspace.resource(NOTE);
  expect(await note.require(Outline).headings()).toEqual([
    { level: 1, text: "Plan" },
    { level: 2, text: "Monday" },
  ]);
  // the same token as on the server, not offered for another type
  expect(client.workspace.resource("resource://notes/a.png").get(Outline)).toBeUndefined();
});

test("another client's write arrives as an event; the outline recomputes", async () => {
  const { h, alice } = await runtime();
  const one = await attach(h, alice);
  const two = await attach(h, alice);
  const outline = () => two.workspace.resource(NOTE).require(Outline).headings();
  expect(await outline()).toHaveLength(2);
  await one.link.run(WriteFile.id, { uri: NOTE, text: "# Plan\n\n## Monday\n\n## Tuesday\n" });
  await settle();
  expect(two.heard).toContain(NOTE);
  expect(one.heard).toContain(NOTE);
  expect((await outline()).map((h) => h.text)).toEqual(["Plan", "Monday", "Tuesday"]);
});

test("the events connection needs read access on the runtime", async () => {
  const { h, alice } = await runtime();
  const bob = await h.login("bob");
  await expect(h.connectWith(bob, RT, "events")).rejects.toMatchObject({ status: 403 });
  await edgeLink(h, alice).call("share", "bob", "read");
  const reader = await attach(h, bob);
  expect(await reader.workspace.resource(NOTE).require(Outline).headings()).toHaveLength(2);
  await edgeLink(h, alice).link.run(WriteFile.id, { uri: NOTE, text: "# Changed\n" });
  await settle();
  expect(reader.heard).toContain(NOTE);
});

test("a reader whose access is taken back, or whose token is revoked, hears no more events", async () => {
  const { h, alice } = await runtime();
  const owner = edgeLink(h, alice);
  await owner.call("share", "bob", "read");
  const unshared = await attach(h, await h.login("bob"));
  await owner.call("share", "carol", "read");
  const carol = await h.login("carol");
  const revoked = await attach(h, carol);
  await owner.call("share", "bob", null);
  await owner.call("revoke", carol);
  await owner.link.run(WriteFile.id, { uri: NOTE, text: "# Secret plan\n" });
  await settle();
  expect(unshared.heard).toEqual([]);
  expect(revoked.heard).toEqual([]);
  // the owner's own connection still hears
  const own = await attach(h, alice);
  await owner.link.run(WriteFile.id, { uri: NOTE, text: "# Plan\n" });
  await settle();
  expect(own.heard).toContain(NOTE);
});

test("after a sleep, a client attaches again and hears events", async () => {
  const { h, alice } = await runtime();
  h.sleep();
  const client = await attach(h, alice);
  await client.link.run(WriteFile.id, { uri: NOTE, text: "# After\n" });
  await settle();
  expect(client.heard).toContain(NOTE);
  expect(await client.workspace.resource(NOTE).require(Outline).headings()).toEqual([
    { level: 1, text: "After" },
  ]);
});
