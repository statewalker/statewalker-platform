// What a fragment instance learns between calls reaches its app runtime (statewalker-root#857):
// `ctx.emit` sends an event that the fragment's runtime half hears through `f.on`; `ctx.watch`
// is the host's watcher of a storage, undefined where the host has none; and a runtime records
// the fragments someone asks its owner to install (`proposeInstall`) until the owner decides.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Application,
  type CommandToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  type FragmentLink,
  type InstallProposal,
  newCatalog,
} from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import "../src/backends.js";
import { localHost } from "../src/index.js";

const Ping = commandToken<{ text: string }, null>("org.example.events/ping");
const Heard = commandToken<Record<string, never>, unknown[]>("org.example.events/heard");
const Watch = commandToken<{ root?: string; backend?: string }, boolean>(
  "org.example.events/watch",
);
const Propose = commandToken<{ ids: string[]; reason?: string }, string[]>(
  "org.example.events/propose",
);

const server = defineServer({
  ping: (ctx, text: string) => {
    ctx.emit({ text });
    return null;
  },
  watch: async (ctx, spec: { backend: string; root?: string }) => {
    const stop = await ctx.watch(spec, (paths) => ctx.emit({ paths }));
    return stop !== undefined;
  },
});

const events = defineFragment({
  id: "org.example.events",
  version: "1.0.0",
  server,
  contributes: (f: FragmentLink<typeof server>) => {
    const heard: unknown[] = [];
    f.on((event) => heard.push(event));
    return [
      command(Ping, async (_scope, { text }) => f.server.ping(text)),
      command(Heard, async () => heard),
      command(Watch, async (_scope, { root, backend = "node" }) =>
        f.server.watch({ backend, root }),
      ),
      command(Propose, async ({ runtime }, { ids, reason }) =>
        runtime.proposeInstall(ids, { reason }),
      ),
    ];
  },
});
const extra = defineFragment({ id: "org.example.extra", version: "1.0.0" });
const app: Application = { id: "org.example.app.events", version: "1.0.0", fragments: [events.id] };
const catalog = newCatalog([app], [events, extra]);

async function runtime() {
  const h = localHost(catalog);
  await h.api("runtime", "alice/events", "create", {
    id: "alice/events",
    owner: "alice",
    application: app.id,
  });
  const run = <A, R>(token: CommandToken<A, R>, args: A) =>
    h.api("runtime", "alice/events", "run", token.id, args) as Promise<R>;
  return { h, run };
}

const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (ok(v) || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
};

test("an event the instance emits reaches its fragment's runtime half", async () => {
  const { run } = await runtime();
  await run(Ping, { text: "hi" });
  expect(
    await until(
      () => run(Heard, {}),
      (h) => h.length > 0,
    ),
  ).toEqual([{ text: "hi" }]);
});

test("the Node host watches a node storage: a file written outside is reported", async () => {
  const root = mkdtempSync(join(tmpdir(), "watch-"));
  const { run } = await runtime();
  expect(await run(Watch, { root })).toBe(true);
  writeFileSync(join(root, "a.md"), "# A");
  const heard = await until(
    () => run(Heard, {}),
    (h) => JSON.stringify(h).includes("/a.md"),
  );
  expect(heard).toContainEqual({ paths: expect.arrayContaining(["/a.md"]) });
});

test("a backend with no watcher on this host answers undefined (the caller scans)", async () => {
  const { run } = await runtime();
  expect(await run(Watch, { backend: "sqlite", root: "x" })).toBe(false);
});

test("proposeInstall records proposals until the owner installs or blocks them", async () => {
  const { h, run } = await runtime();
  const proposals = async () =>
    ((await h.api("runtime", "alice/events", "describe")) as { proposals: InstallProposal[] })
      .proposals;
  expect(await proposals()).toEqual([]);
  // installed, unknown and already proposed ids are skipped
  expect(
    await run(Propose, { ids: [extra.id, events.id, "org.example.none"], reason: "nature x" }),
  ).toEqual([extra.id]);
  expect(await run(Propose, { ids: [extra.id], reason: "nature y" })).toEqual([]);
  expect(await proposals()).toEqual([
    { id: extra.id, reasons: ["nature x", "nature y"], at: expect.any(Number) },
  ]);
  // nothing was installed
  const describe = () =>
    h.api("runtime", "alice/events", "describe") as Promise<{ fragments: string[] }>;
  expect((await describe()).fragments).not.toContain(extra.id);
  // the owner installs it: the proposal is gone
  await h.api("runtime", "alice/events", "install", extra.id);
  expect(await proposals()).toEqual([]);
  // a blocked fragment is never proposed, and blocking drops a pending proposal
  await h.api("runtime", "alice/events", "remove", extra.id);
  expect(await run(Propose, { ids: [extra.id] })).toEqual([extra.id]);
  await h.api("runtime", "alice/events", "consent", extra.id, "block");
  expect(await proposals()).toEqual([]);
  expect(await run(Propose, { ids: [extra.id] })).toEqual([]);
});
