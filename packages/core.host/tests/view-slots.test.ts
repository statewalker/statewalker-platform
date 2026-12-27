// Views in the slots of other views: a call's target, whose the views in a slot are, and what
// keeps a view from being shown inside itself without end. The commands run as fragments' do,
// through a registry and `withCaller`; the hub is the runtime's own.

import {
  type AnyFragment,
  type CommandScope,
  command,
  commandToken,
  contribute,
  defineFragment,
  filling,
  type Principal,
  Registry,
  resultView,
  Views,
  type ViewsApi,
  viewType,
  Workspace,
  withCaller,
} from "@statewalker/core.sdk";
import { column, editorHead, slot, text } from "@statewalker/core.sdk/a2ui";
import { s } from "@statewalker/core.sdk/schema";
import type { ViewTarget } from "@statewalker/core.sdk/views";
import { expect, test, vi } from "vitest";
import { RuntimeViews } from "../src/index.js";
import { Subscriber } from "../src/testing.js";
import {
  MAX_DEPTH,
  MAX_FILLINGS,
  MAX_RESULT,
  MAX_RESULTS_KEPT,
  viewKey,
} from "../src/view-slots.js";

// biome-ignore lint/suspicious/noExplicitAny: view models are any JSON
type Json = any;
const Any = s.json<Json>({ type: "object" });
const token = (id: string) => commandToken(`test/${id}`, { title: id, input: Any, output: Any });
/** Opens page `page`, then runs what its `with` names in its slot: [command, args]. */
const ShowPage = token("page");
/** Opens a list of results for `q`, then shows each of `pages` in it. */
const ShowResults = token("results");
/** Shows itself in itself, its arguments new each time. */
const Again = token("again");
/** Opens a view of the caller's own. */
const ShowMine = token("mine");
const Editor = token("editor");
const Fails = commandToken("test/fails", {
  title: "fails",
  access: "read",
  embed: "once-asked",
  input: Any,
  output: Any,
});
/** Answers `of`, opening nothing: with a view of its result, and without. */
const Find = commandToken("test/find", {
  title: "find",
  access: "read",
  embed: "once-asked",
  input: Any,
  output: Any,
});
const Count = token("count");
/** As `Count`, run as a text that names it is shown; and one that writes. */
const Quick = commandToken("test/quick", {
  title: "Quick",
  access: "read",
  embed: "at-once",
  input: Any,
  output: Any,
});
const Headed = commandToken("test/headed", { title: "Headed", access: "read", embed: "at-once" });
/** Marked as one that reads, though it leaves something behind: no text may run it. */
const Leaves = commandToken("test/leaves", { title: "Leaves", access: "read" });
const Writes = commandToken("test/writes", { title: "Writes", access: "write" });
/** Opens each of `ids`, `ms` later. */
const Several = commandToken("test/several", {
  title: "several",
  access: "read",
  embed: "once-asked",
  input: Any,
  output: Any,
});

/** What the pages show in their slot, by page. */
type Pages = Record<string, [ReturnType<typeof token>, Json][]>;

/** What `Several` opens, and `Count` answers, for a name: changes between runs of the same call. */
const latest: Record<string, string[]> = {};
/** How long `Count` takes, by name. */
const waits: Record<string, number> = {};

async function setup(pages: Pages = {}) {
  const runs: string[] = [];
  const fragment = defineFragment({
    id: "test",
    title: "Test",
    contributes: [
      command(ShowPage, async (ctx, { page }) => {
        runs.push(`page ${page}`);
        const surfaceId = await ctx.get(Views).open({ id: `page:${page}`, type: "test/page" });
        for (const [shown, args] of pages[page] ?? [])
          await ctx.runtime.run(shown, args, { target: { slot: "body", in: surfaceId } });
        return { surfaceId };
      }),
      command(ShowResults, async (ctx, { q, pages: found = [] }) => {
        runs.push(`results ${q}`);
        const surfaceId = await ctx
          .get(Views)
          .open({ id: "results", type: "test/page", params: { q } });
        for (const page of found)
          await ctx.runtime.run(ShowPage, { page }, { target: { slot: "body", in: surfaceId } });
        return { surfaceId };
      }),
      command(Again, async (ctx, { n, slot: name = "body" }) => {
        runs.push(`again ${n}`);
        const surfaceId = await ctx.get(Views).open({ id: `again:${n}`, type: "test/page" });
        await ctx.runtime.run(
          Again,
          { n: n + 1, slot: name },
          { target: { slot: name, in: surfaceId } },
        );
        return { surfaceId };
      }),
      command(ShowMine, async (ctx, { user }) => ({
        surfaceId: await ctx
          .get(Views)
          .open({ id: `mine:${user}`, type: "test/page", params: { user } }),
      })),
      command(Editor, async (ctx) => ({
        surfaceId: await ctx.get(Views).open({ id: "editor:resource://a/b", type: "test/page" }),
      })),
      command(Several, async (ctx, { ids, ms }) => {
        runs.push("several");
        const list = typeof ids === "string" ? latest[ids] : ids;
        if (ms) await new Promise((r) => setTimeout(r, ms));
        for (const id of list ?? [])
          await ctx.get(Views).open({ id, type: "test/page", params: { of: id } });
        return {};
      }),
      command(Fails, async (ctx) => ({
        surfaceId: await ctx.get(Views).open({ id: "fails", type: "test/fails" }),
      })),
      command(Find, async (_, { of }) => {
        runs.push("find");
        return of;
      }),
      command(Quick, async (_, args) => {
        runs.push("quick");
        return (args as Json).of;
      }),
      command(Leaves, async () => runs.push("leaves")),
      viewType({
        type: "test/headed",
        data: ["title"],
        components: () => [column("root", ["head"]), ...editorHead("A file")],
      }),
      command(Headed, async (ctx) => ({
        surfaceId: await ctx.get(Views).open({ id: "headed", type: "test/headed" }),
      })),
      command(Writes, async () => runs.push("writes")),
      command(Count, async (_, { of, ms }) => {
        const answer = typeof of === "string" ? latest[of] : of;
        const wait = typeof ms === "string" ? waits[ms] : ms;
        if (wait) await new Promise((r) => setTimeout(r, wait));
        return answer;
      }),
      resultView(Find, {
        data: ["words"],
        load: (view, _, { args, result }) => {
          view.data.words = `${args.q}: ${result.found}`;
        },
        components: () => [text("root", "")],
      }),
      viewType({
        type: "test/page",
        slots: { body: { many: true }, one: {} },
        data: [],
        async load() {},
        components: () => [slot("root", "body")],
      }),
      // its slots are those its text names, each with its call
      viewType({
        type: "test/text",
        data: ["calls"],
        async load({ data }) {
          data.calls ??= [];
        },
        slots: ({ data }) =>
          Object.fromEntries(
            (data.calls as [string, Json][]).map(([c, args]) => [
              JSON.stringify([c, args]),
              { call: { command: c, args }, part: (args as { part?: string }).part },
            ]),
          ),
        components: () => [text("root", "")],
      }),
      viewType({
        type: "test/fails",
        data: [],
        async load() {
          throw new Error("no");
        },
        components: () => [text("root", "")],
      }),
    ],
  });
  const registry = new Registry();
  const workspace = new Workspace({ id: "test", registry });
  const scope = { workspace } as CommandScope;
  const hub = new RuntimeViews((t) => registry.viewType(t), scope);
  const user = (caller?: string) => (caller ? caller.replace("token-", "") : undefined);
  scope.runtime = {
    principal: (o: { caller?: string }) => ({ user: user(o?.caller) }) as Principal,
  } as never;
  registry.add({
    id: Views.id,
    level: "workspace",
    source: "runtime",
    create: () =>
      ({
        open: (ref, at) => hub.openAt(ref, at),
        update: async (id, fields) => hub.update(id, fields),
        admit: (target, call, at) => hub.admit(target, call, user(call.caller), at),
        show: ({ result, caller, ...call }, target, at) =>
          hub.show(call, result, target, user(caller), at),
      }) as ViewsApi,
  });
  contribute(registry, fragment as AnyFragment, async () => undefined, scope);
  /** Runs a command as `caller`, at `target`, as `runtime.run` does. */
  const run = (c: { id: string }, args: Json, target?: ViewTarget, caller?: string) =>
    withCaller(scope, caller ?? "token-ann").runtime.run(
      c as typeof ShowPage,
      args,
      target ? { target } : {},
    ) as Promise<Json>;
  /** What the slots of a view hold: ids of views, with links as "(reason)". */
  const inside = (id: string, name?: string): string[] =>
    hub.list().flatMap((other) => {
      const at = (hub.get(other)?.data.surface as Json)?.in;
      if (at?.view !== id || (name && at.slot !== name)) return [];
      const view = hub.get(other);
      return [view?.params.reason ? `(${view.params.reason})` : other];
    });
  const shown = (id: string): Json =>
    inside(id).map((other) =>
      other.startsWith("(") ? other : { [other.replace(/^slot:\w+:/, "")]: shown(other) },
    );
  return { hub, run, runs, inside, shown, registry, scope };
}

const body = (id: string): ViewTarget => ({ slot: "body", in: id });

test("a call's target puts its view in the slot, as a copy; the view stays where it was too", async () => {
  const { hub, run, inside } = await setup();
  await run(ShowPage, { page: "a" });
  await run(ShowPage, { page: "b" });
  const { surfaceId } = await run(ShowPage, { page: "b" }, body("page:a"));
  expect(surfaceId).not.toBe("page:b");
  expect(inside("page:a")).toEqual([surfaceId]);
  expect(hub.get(surfaceId)?.data.surface).toMatchObject({ in: { view: "page:a", slot: "body" } });
  expect(hub.get("page:b")?.data.surface).not.toHaveProperty("in");
  // the same call again finds it there
  expect(await run(ShowPage, { page: "b" }, body("page:a"))).toEqual({ surfaceId });
  expect(inside("page:a")).toEqual([surfaceId]);
});

test("a slot for one shows the last call's view; one for many, each", async () => {
  const { run, inside } = await setup();
  await run(ShowPage, { page: "a" });
  const one = { slot: "one", in: "page:a" };
  await run(ShowPage, { page: "b" }, one);
  const { surfaceId } = await run(ShowPage, { page: "c" }, one);
  expect(inside("page:a", "one")).toEqual([surfaceId]);
  await run(ShowPage, { page: "b" }, body("page:a"));
  await run(ShowPage, { page: "c" }, body("page:a"));
  expect(inside("page:a", "body")).toHaveLength(2);
});

test("a target that is not there leaves the view to open where it would without it", async () => {
  const { run, hub } = await setup();
  expect(await run(ShowPage, { page: "b" }, body("page:gone"))).toEqual({ surfaceId: "page:b" });
  await run(ShowPage, { page: "a" });
  const target = { slot: "nothing", in: "page:a" };
  expect(await run(ShowPage, { page: "c" }, target)).toEqual({ surfaceId: "page:c" });
  // an editor is one for everyone: never a copy
  expect(await run(Editor, {}, body("page:a"))).toEqual({ surfaceId: "editor:resource://a/b" });
  expect(hub.get("editor:resource://a/b")?.data.surface).not.toHaveProperty("in");
});

test("a place on the page goes before those its type names", async () => {
  const { run, hub } = await setup();
  await run(ShowPage, { page: "a" }, { zone: "aside" });
  expect(hub.get("page:a")?.data.surface).toMatchObject({ place: [{ zone: "aside" }] });
});

test("what is in a view goes with it, and a view that does not load leaves nothing", async () => {
  const { run, hub, inside } = await setup({ b: [[ShowPage, { page: "c" }]] });
  await run(ShowPage, { page: "a" });
  await run(ShowPage, { page: "b" }, body("page:a"));
  expect(hub.list()).toHaveLength(3);
  await expect(run(Fails, {}, body("page:a"))).rejects.toThrow("no");
  expect(inside("page:a")).toHaveLength(1);
  hub.remove("page:a");
  expect(hub.list()).toEqual([]);
  expect(hub.snapshot()).toEqual([]);
});

test("a restart keeps the views in their slots, and what keeps them from repeating", async () => {
  const first = await setup();
  await first.run(ShowPage, { page: "a" });
  const { surfaceId } = await first.run(ShowPage, { page: "b" }, body("page:a"));
  const next = await setup();
  await next.hub.restore(JSON.parse(JSON.stringify(first.hub.snapshot())));
  expect(next.inside("page:a")).toEqual([surfaceId]);
  await next.run(ShowPage, { page: "a" }, body(surfaceId));
  expect(next.inside(surfaceId)).toEqual(["(repeated)"]);
});

// ---- whose ------------------------------------------------------------------------------------

test("a member's view in a shared one is seen by them alone, and nobody fills another's", async () => {
  const { run, hub } = await setup();
  await run(ShowPage, { page: "a" });
  const { surfaceId } = await run(ShowMine, { user: "ann" }, body("page:a"));
  const see = async (user: string) => {
    const { port1, port2 } = new MessageChannel();
    hub.serve(port1 as never, { user, readOnly: false, token: `token-${user}` });
    const tab = new Subscriber("tab", port2 as never);
    await tab.until(() => tab.model("page:a"));
    await new Promise((r) => setTimeout(r, 20));
    const seen = [surfaceId, "mine:ann", inAnns].map((id) => !!tab.model(id));
    port1.close();
    port2.close();
    return seen;
  };
  await run(ShowMine, { user: "ann" });
  // a view everyone may see, shown in a view of ann's, is ann's there
  const inAnns = (await run(ShowPage, { page: "b" }, body("mine:ann"))).surfaceId;
  expect(await see("ann")).toEqual([true, true, true]);
  expect(await see("bob")).toEqual([false, false, false]);
  // bob names ann's view: as one that is not there
  expect(await run(ShowPage, { page: "c" }, body("mine:ann"), "token-bob")).toEqual({
    surfaceId: "page:c",
  });
});

// ---- no end ------------------------------------------------------------------------------------

test("a page that shows a search that shows the page: a link the second time", async () => {
  const { run, runs, shown } = await setup({
    wiki: [[ShowResults, { q: "x", pages: ["wiki", "other"] }]],
  });
  await run(ShowPage, { page: "wiki" });
  expect(shown("page:wiki")).toEqual([{ results: ["(repeated)", { "page:other": [] }] }]);
  // it ran once more, to find it would show the page in itself, and its own search did not
  expect(runs).toEqual(["page wiki", "results x", "page wiki", "page other"]);
  // the same page inside another: its call is in the chain by then, and is not run
  runs.length = 0;
  await run(ShowPage, { page: "home" });
  await run(ShowPage, { page: "wiki" }, body("page:home"));
  expect(shown("page:home")).toEqual([
    { "page:wiki": [{ results: ["(repeated)", { "page:other": [] }] }] },
  ]);
  expect(runs).toEqual(["page home", "page wiki", "results x", "page other"]);
});

test("arguments that change each time: only so many deep, then a link", async () => {
  const { run, runs, shown } = await setup();
  await run(Again, { n: 0 });
  expect(runs).toHaveLength(MAX_DEPTH + 1);
  expect(shown("again:0")).toEqual([{ "again:1": [{ "again:2": [{ "again:3": ["(deep)"] }] }] }]);
});

test("the same where the slot is not there: the calls still end", async () => {
  const { run, runs } = await setup();
  await run(Again, { n: 0, slot: "gone" });
  expect(runs).toHaveLength(MAX_DEPTH + 1);
});

test("an outermost view holds so many, at any depth, however many calls come at once", async () => {
  const { run, runs, inside, hub } = await setup();
  await run(ShowPage, { page: "a" });
  const { surfaceId } = await run(ShowPage, { page: "b" }, body("page:a"));
  await Promise.all(
    Array.from({ length: 40 }, (_, i) => run(ShowPage, { page: `n${i}` }, body(surfaceId))),
  );
  const held = inside(surfaceId);
  expect(held.filter((id) => id !== "(full)")).toHaveLength(MAX_FILLINGS - 1);
  expect(held.filter((id) => id === "(full)")).toHaveLength(1);
  // full: the next calls are not run
  runs.length = 0;
  expect(await run(ShowPage, { page: "more" }, body("page:a"))).toBeUndefined();
  expect(runs).toEqual([]);
  // room again once one goes
  hub.remove(held.find((id) => id.includes("page:n1")) as string);
  expect(await run(ShowPage, { page: "more" }, body("page:a"))).toBeDefined();
});

test("a link fills nothing: a call for a slot of one is not run", async () => {
  const { run, runs, hub } = await setup();
  await run(ShowPage, { page: "a" });
  await run(ShowPage, { page: "a" }, body("page:a"));
  const link = hub.list().find((id) => id.includes("runtime/closed")) as string;
  expect(hub.get(link)?.data).toMatchObject({
    reason: "Already shown above",
    command: ShowPage.id,
    args: { page: "a" },
  });
  runs.length = 0;
  expect(await run(ShowPage, { page: "z" }, body(link))).toBeUndefined();
  expect(runs).toEqual([]);
});

test("a view's load keeps no target: a view that reloads shows nothing more by itself", async () => {
  const { registry, scope } = await setup();
  let seen: unknown = "not loaded";
  contribute(
    registry,
    defineFragment({
      id: "other",
      title: "Other",
      contributes: [
        viewType({
          type: "other/view",
          data: [],
          load: async (_, ctx) => {
            seen = [ctx.target, ctx.within];
          },
          components: () => [text("root", "")],
        }),
      ],
    }) as AnyFragment,
    async () => undefined,
    { ...scope, target: body("x"), within: {} },
  );
  const type = registry.viewType("other/view");
  await type?.load({ data: {} } as never, { ...scope, target: body("x"), within: {} });
  expect(seen).toEqual([undefined, undefined]);
});

test("what a call does by the id it gave its view is done to the copy", async () => {
  const { registry, scope, run, hub } = await setup();
  const Fixed = token("fixed");
  contribute(
    registry,
    defineFragment({
      id: "test",
      title: "Fixed",
      contributes: [
        viewType({
          type: "test/fixed",
          data: ["n"],
          async load() {},
          components: () => [text("root", "")],
        }),
        command(Fixed, async (ctx) => {
          const views = ctx.get(Views);
          const surfaceId = await views.open({ id: "fixed", type: "test/fixed" });
          await views.update("fixed", { n: 1 });
          return { surfaceId };
        }),
      ],
    }) as AnyFragment,
    async () => undefined,
    scope,
  );
  await run(ShowPage, { page: "a" });
  const { surfaceId } = await run(Fixed, {}, body("page:a"));
  expect(hub.get(surfaceId)?.data.n).toBe(1);
  expect(hub.get("fixed")).toBeUndefined();
});

test("one call holds to the limit too, however many views it opens", async () => {
  const { run, inside } = await setup();
  await run(ShowPage, { page: "a" });
  await run(Several, { ids: Array.from({ length: 30 }, (_, i) => `v${i}`) }, body("page:a"));
  expect(inside("page:a")).toHaveLength(MAX_FILLINGS + 1);
  expect(inside("page:a").at(-1)).toBe("(full)");
});

test("the line that says a view is full goes once a call finds room", async () => {
  const { run, inside, hub } = await setup();
  await run(ShowPage, { page: "a" });
  for (let i = 0; i <= MAX_FILLINGS; i++) await run(ShowPage, { page: `n${i}` }, body("page:a"));
  expect(inside("page:a")).toContain("(full)");
  hub.remove(inside("page:a")[0] as string);
  await run(ShowPage, { page: `n${MAX_FILLINGS}` }, body("page:a"));
  expect(inside("page:a")).toHaveLength(MAX_FILLINGS);
  expect(inside("page:a")).not.toContain("(full)");
});

// ---- which one a slot shows --------------------------------------------------------------------

test("a call that shows another view the next time takes the place of its own", async () => {
  const { run, shown } = await setup();
  await run(ShowPage, { page: "a" });
  for (const target of [body("page:a"), { slot: "one", in: "page:a" }]) {
    latest.x = ["item1"];
    await run(Several, { ids: "x" }, target);
    latest.x = ["item2"];
    await run(Several, { ids: "x" }, target);
  }
  expect(shown("page:a")).toEqual([{ item2: [] }, { item2: [] }]);
});

test("a slot for one shows the last call's view, not the last to load", async () => {
  const { run, shown } = await setup();
  await run(ShowPage, { page: "a" });
  const one = { slot: "one", in: "page:a" };
  await Promise.all([
    run(Several, { ids: ["slow"], ms: 40 }, one),
    run(Several, { ids: ["fast"] }, one),
  ]);
  expect(shown("page:a")).toEqual([{ fast: [] }]);
});

test("a member's own view leaves what the others see in a slot for one, and comes over it", async () => {
  const { run, inside, hub } = await setup();
  await run(ShowPage, { page: "a" });
  const one = { slot: "one", in: "page:a" };
  const everyones = (await run(ShowPage, { page: "b" }, one)).surfaceId;
  const bobs = (await run(ShowMine, { user: "bob" }, one, "token-bob")).surfaceId;
  expect(inside("page:a")).toEqual([everyones, bobs]);
  const order = (id: string) => (hub.get(id)?.data.surface as Json)?.in.order;
  expect(order(bobs)).toBeGreaterThan(order(everyones));
  // shown again, everyone's is the last
  await run(ShowPage, { page: "b" }, one);
  expect(order(everyones)).toBeGreaterThan(order(bobs));
});

test("a link whose view closed while it loaded is not left behind", async () => {
  const { run, hub } = await setup();
  await run(ShowPage, { page: "a" });
  const linked = run(ShowPage, { page: "a" }, body("page:a"));
  hub.remove("page:a");
  await linked;
  expect(hub.list().filter((id) => id.includes("runtime/closed"))).toEqual([]);
});

test("an update from outside a call reaches a view's copies, those with other params apart", async () => {
  const { run, hub, inside } = await setup();
  await run(ShowPage, { page: "a" });
  await run(ShowResults, { q: "one" }, body("page:a"));
  await run(ShowResults, { q: "two" }, body("page:a"));
  const reloaded: string[] = [];
  const reload = hub.reload.bind(hub);
  hub.reload = async (id) => {
    reloaded.push(id);
    await reload(id);
  };
  hub.update("results", {});
  expect(reloaded).toEqual([]);
  hub.update("results", {}, { copies: true });
  expect(reloaded).toEqual(expect.arrayContaining(inside("page:a")));
  await run(ShowResults, { q: "two" });
  reloaded.length = 0;
  await hub.reloadAll("results");
  expect(reloaded).toEqual(["results", inside("page:a")[1]]);
});

test("a call run again keeps the views it shows again, all of them, and what is in them", async () => {
  const { run, inside } = await setup();
  await run(ShowPage, { page: "a" });
  latest.x = ["one", "two"];
  await run(Several, { ids: "x" }, body("page:a"));
  const before = inside("page:a");
  await run(ShowPage, { page: "in-two" }, body(before[1] as string));
  await run(Several, { ids: "x" }, body("page:a"));
  expect(inside("page:a")).toEqual(before);
  expect(inside(before[1] as string)).toHaveLength(1);
  latest.x = ["two"];
  await run(Several, { ids: "x" }, body("page:a"));
  expect(inside("page:a")).toEqual([before[1]]);
});

test("an earlier, slower call that shows the last one's view leaves it the last", async () => {
  const { run, shown } = await setup();
  await run(ShowPage, { page: "a" });
  const one = { slot: "one", in: "page:a" };
  latest.a1 = ["A"];
  latest.a3 = ["A"];
  await Promise.all([
    run(Several, { ids: "a1", ms: 20 }, one),
    run(Several, { ids: ["B"], ms: 40 }, one),
    run(Several, { ids: "a3" }, one),
  ]);
  expect(shown("page:a")).toEqual([{ A: [] }]);
});

test("a call whose view another took the place of shows nothing more, anywhere", async () => {
  const { run, runs, hub } = await setup();
  await run(ShowPage, { page: "a" });
  const { surfaceId } = await run(ShowPage, { page: "b" }, { slot: "one", in: "page:a" });
  await run(ShowPage, { page: "c" }, { slot: "one", in: "page:a" });
  runs.length = 0;
  expect(await run(ShowPage, { page: "d" }, body(surfaceId))).toBeUndefined();
  expect(runs).toEqual([]);
  expect(hub.get("page:d")).toBeUndefined();
});

test("a view shows itself again from its own action", async () => {
  const { registry, scope, run, hub } = await setup();
  const Self = token("self");
  contribute(
    registry,
    defineFragment({
      id: "test",
      title: "Self",
      contributes: [
        viewType({
          type: "test/self",
          data: [],
          async load() {},
          components: () => [text("root", "")],
          actions: {
            again: async ({ ctx }) => {
              await ctx.runtime.run(Self, {}, { target: { slot: "one", in: "page:a" } });
            },
          },
        }),
        command(Self, async (ctx) => ({
          surfaceId: await ctx.get(Views).open({ id: "self", type: "test/self" }),
        })),
      ],
    }) as AnyFragment,
    async () => undefined,
    scope,
  );
  await run(ShowPage, { page: "a" });
  const { surfaceId } = await run(Self, {}, { slot: "one", in: "page:a" });
  const { port1, port2 } = new MessageChannel();
  hub.serve(port1 as never, { user: "ann", readOnly: false, token: "token-ann" });
  const tab = new Subscriber("tab", port2 as never);
  await tab.until(() => tab.model(surfaceId));
  expect(await tab.act(surfaceId, "again")).toEqual({ ok: true });
  port1.close();
  port2.close();
}, 2_000);

test("two calls open one view at once and one fails: it is still known to be in the slot", async () => {
  const { registry, scope, run, hub, inside } = await setup();
  const Flaky = token("flaky");
  let loads = 0;
  contribute(
    registry,
    defineFragment({
      id: "test",
      title: "Flaky",
      contributes: [
        viewType({
          type: "test/flaky",
          data: [],
          async load() {
            if (loads++ === 0) throw new Error("the first time");
            await new Promise((r) => setTimeout(r, 20));
          },
          components: () => [text("root", "")],
        }),
        command(Flaky, async (ctx) => ({
          surfaceId: await ctx.get(Views).open({ id: "flaky", type: "test/flaky" }),
        })),
      ],
    }) as AnyFragment,
    async () => undefined,
    scope,
  );
  await run(ShowPage, { page: "a" });
  await Promise.allSettled([run(Flaky, {}, body("page:a")), run(Flaky, {}, body("page:a"))]);
  expect(inside("page:a")).toHaveLength(1);
  hub.remove("page:a");
  expect(hub.list()).toEqual([]);
});

/** What the views in the slots of `id` hold. */
const held = (hub: RuntimeViews, id: string) =>
  hub.list().flatMap((other) => {
    const view = hub.get(other);
    const at = (view?.data.surface as Json)?.in;
    return at?.view === id ? [{ id: other, type: view?.type, data: view?.data as Json }] : [];
  });

test("a command that opens nothing shows what it answered: in its own view, or as a table", async () => {
  const { hub, run } = await setup();
  const { surfaceId } = await run(ShowPage, { page: "a" });
  const answer = await run(Find, { q: "roof", of: { found: 3 } }, body(surfaceId));
  expect(answer).toEqual({ found: 3 });
  await run(Count, { of: { rows: [{ n: 1 }] } }, body(surfaceId));
  expect(held(hub, surfaceId).map(({ type, data }) => [type, data.words ?? data.result])).toEqual([
    ["test/find-result", "roof: 3"],
    ["runtime/result", { rows: [{ n: 1 }] }],
  ]);
  // it is the caller's alone
  for (const { id } of held(hub, surfaceId)) expect(hub.get(id)?.params.user).toBe("ann");
  // again with another answer: in the place of the first
  await run(Find, { q: "roof", of: { found: 3 } }, body(surfaceId));
  expect(held(hub, surfaceId)).toHaveLength(2);
  // nothing said, nothing shown; nor for a command whose own view is there
  await run(Count, { of: {} }, body(surfaceId));
  await run(ShowPage, { page: "b" }, body(surfaceId));
  expect(held(hub, surfaceId).map(({ type }) => type)).toEqual([
    "test/find-result",
    "runtime/result",
    "test/page",
  ]);
});

test("a place on the page shows an answer in a tab of its own", async () => {
  const { hub, run } = await setup();
  await run(Find, { q: "roof", of: { found: 3 } }, { zone: "aside" });
  const [id] = hub.list();
  expect(hub.get(id as string)?.data.surface).toMatchObject({ place: [{ zone: "aside" }] });
  await run(Find, { q: "roof", of: { found: 3 } });
  expect(hub.list()).toEqual([id]);
});

test("an answer kept from before is shown without running its command, where there is room", async () => {
  const { hub, run, runs, inside, scope } = await setup();
  const { surfaceId } = await run(ShowPage, { page: "a" });
  const views = scope.workspace.require(Views);
  const kept = (n: number, target: ViewTarget = body(surfaceId)) =>
    views.show?.(
      { command: Find.id, args: { q: "roof", n }, result: { found: n }, caller: "token-ann" },
      target,
    );
  expect(await kept(1)).toBe(inside(surfaceId)[0]);
  expect(held(hub, surfaceId)[0]?.data.words).toBe("roof: 1");
  // not where nothing is, nor in a tab instead
  const before = hub.list();
  expect(await kept(2, body("gone"))).toBeUndefined();
  expect(hub.list()).toEqual(before);
  for (let n = 2; n <= MAX_FILLINGS + 1; n++) await kept(n);
  expect(inside(surfaceId).at(-1)).toBe("(full)");
  // its link does not offer to run it
  expect(held(hub, surfaceId).at(-1)?.data.open).toBe("");
  expect(runs).not.toContain("find");
});

test("an answer too large to draw is said to be", async () => {
  const { run, inside } = await setup();
  const { surfaceId } = await run(ShowPage, { page: "a" });
  await run(Count, { of: { text: "x".repeat(MAX_RESULT) } }, body(surfaceId));
  expect(inside(surfaceId)).toEqual(["(large)"]);
});

test("a run that answers nothing takes away what the same call showed its caller before", async () => {
  const { hub, run, inside } = await setup();
  const { surfaceId } = await run(ShowPage, { page: "a" });
  const jobs = (target: ViewTarget, caller?: string) => run(Count, { of: "jobs" }, target, caller);
  latest.jobs = ["x", "y"];
  for (const caller of ["token-ann", "token-bob"]) await jobs(body(surfaceId), caller);
  await run(ShowPage, { page: "b" }, body(surfaceId));
  latest.jobs = [];
  await jobs(body(surfaceId));
  expect(inside(surfaceId).map((id) => hub.get(id)?.params.user)).toEqual(["bob", undefined]);
  // in a slot for one, whatever call was there; not what everyone sees
  const one = { slot: "one", in: surfaceId };
  await run(Count, { of: { n: 1 } }, one);
  await jobs(one);
  expect(inside(surfaceId, "one")).toEqual([]);
  await run(ShowPage, { page: "b" }, one);
  await jobs(one, "token-bob");
  expect(inside(surfaceId, "one")).toHaveLength(1);
});

test("a slow run shows nothing once a later one of the same call answered nothing", async () => {
  const { run, inside } = await setup();
  const { surfaceId } = await run(ShowPage, { page: "a" });
  latest.jobs = ["x"];
  const args = { of: "jobs", ms: "slow" };
  waits.slow = 30;
  const slow = run(Count, args, body(surfaceId));
  await new Promise((r) => setTimeout(r, 5));
  latest.jobs = [];
  waits.slow = 0;
  await run(Count, args, body(surfaceId));
  await slow;
  expect(inside(surfaceId)).toEqual([]);
});

test("an answer that comes once the view it was for has closed is not shown", async () => {
  const { hub, run } = await setup();
  const { surfaceId } = await run(ShowPage, { page: "a" });
  const slow = run(Count, { of: { n: 1 }, ms: 20 }, body(surfaceId));
  await new Promise((r) => setTimeout(r, 5));
  hub.remove(surfaceId);
  expect(await slow).toEqual({ n: 1 });
  expect(hub.list()).toEqual([]);
});

test("two members who get the same answer each see their own", async () => {
  const { hub, run, inside } = await setup();
  const { surfaceId } = await run(ShowPage, { page: "a" });
  for (const caller of ["token-ann", "token-bob"]) {
    await run(Count, { of: { n: 1 } }, body(surfaceId), caller);
    await run(Count, { of: { n: 1 } }, { zone: "aside" }, caller);
  }
  const of = (ids: string[]) => ids.map((id) => hub.get(id)?.params.user).sort();
  expect(of(inside(surfaceId))).toEqual(["ann", "bob"]);
  expect(of(hub.list().filter((id) => id.startsWith("result:")))).toEqual(["ann", "bob"]);
});

test("the snapshot keeps the answers shown last, up to a size", async () => {
  const { hub, run, inside } = await setup();
  const { surfaceId } = await run(ShowPage, { page: "a" });
  const text = "x".repeat(MAX_RESULT - 100);
  for (let n = 1; n <= 4; n++) await run(Count, { of: { n, text } }, body(surfaceId));
  const kept = hub.snapshot();
  expect(JSON.stringify(kept).length).toBeLessThan(MAX_RESULTS_KEPT + 10_000);
  const shown = inside(surfaceId);
  expect(shown).toHaveLength(4);
  expect(kept.map(({ id }) => id)).toEqual([surfaceId, ...shown.slice(-2)]);
});

type Call = [{ id: string }, Json];
/** A text whose slots name `calls`, and how a page fills them. */
async function textOf(calls: Call[]) {
  const made = await setup();
  const { hub, run, runs, inside, registry } = made;
  const write = async (next: Call[]) => {
    hub.update("text:a", { calls: next.map(([c, args]) => [c.id, args]) });
    await new Promise((r) => setTimeout(r, 0));
  };
  await hub.open({ id: "text:a", type: "test/text" });
  await write(calls);
  const fill = ([c, args]: Call, o: { go?: boolean; user?: string; sees?: () => boolean } = {}) =>
    hub.fill({ slot: JSON.stringify([c.id, args]), in: "text:a" }, o.user ?? "ann", {
      go: o.go,
      sees: o.sees,
      known: (id) => registry.command(id),
      run: (id, a, target) => run({ id }, a, target, `token-${o.user ?? "ann"}`),
    });
  const closed = () =>
    inside("text:a").flatMap((id) => {
      const all = hub.list().map((other) => hub.get(other));
      return id.startsWith("(") ? all.filter((v) => `(${v?.params.reason})` === id) : [];
    });
  return { ...made, write, fill, closed, runs };
}

test("a slot's own call runs at once when its command says so, else once asked for", async () => {
  const [now, later]: [Call, Call] = [
    [Quick, { of: { n: 1 } }],
    [Find, { q: "roof", of: { found: 3 } }],
  ];
  const { hub, fill, inside, closed, runs } = await textOf([now, later]);
  expect(await fill(now)).toBe(true);
  expect(held(hub, "text:a").map(({ data }) => data.result)).toEqual([{ n: 1 }]);
  await fill(later);
  expect(inside("text:a")).toContain("(asks)");
  expect(runs).not.toContain("find");
  const [ask] = closed();
  expect(ask?.data).toMatchObject({ open: "Show", fill: { in: "text:a" } });
  await fill(later, { go: true });
  expect(inside("text:a").some((id) => id.startsWith("("))).toBe(false);
  expect(held(hub, "text:a").map(({ data }) => data.words ?? data.result)).toEqual([
    { n: 1 },
    "roof: 3",
  ]);
  // what is there stays, and each member has their own
  await fill(later);
  expect(runs.filter((r) => r === "find")).toHaveLength(1);
  await fill(now, { user: "bob" });
  expect(held(hub, "text:a")).toHaveLength(3);
});

test("a slot's own call never writes, and a line says what is not shown", async () => {
  const calls: Call[] = [
    [Writes, {}],
    [{ id: "test/none" }, {}],
    [Quick, { of: {} }],
    [Fails, {}],
    [Leaves, {}],
  ];
  const { fill, inside, closed, runs } = await textOf(calls);
  for (const call of calls) await fill(call, { go: true });
  expect(inside("text:a")).toEqual(["(refused)", "(unknown)", "(empty)", "(failed)", "(refused)"]);
  expect(runs).not.toContain("writes");
  expect(runs).not.toContain("leaves");
  const said = (reason: string) => closed().find((v) => v?.params.reason === reason)?.data;
  expect(said("failed")?.open).toBe("Try again");
  expect(said("refused")?.open).toBe("");
  expect(said("unknown")?.reason).toContain("test/none");
  // a slot the text does not name is not there
  expect(await fill([Quick, { of: { n: 2 } }])).toBe(false);
});

test("a call that fails once it is asked for says why, and says so again as its reason changes", async () => {
  const call: Call = [Fails, {}];
  const { fill, closed, inside } = await textOf([call]);
  await fill(call);
  expect(inside("text:a")).toEqual(["(asks)"]);
  await fill(call, { go: true });
  expect(inside("text:a")).toEqual(["(failed)"]);
  expect(closed()[0]?.data.reason).toContain("no");
});

test("a second click while a call runs does not run it twice; the slot says it runs", async () => {
  const call: Call = [Several, { ids: ["one"], ms: 30 }];
  const { fill, inside, runs } = await textOf([call]);
  await fill(call);
  const first = fill(call, { go: true });
  await new Promise((r) => setTimeout(r, 10));
  expect(inside("text:a")).toEqual(["(running)"]);
  await fill(call, { go: true });
  await first;
  expect(inside("text:a")).toEqual([expect.stringMatching(/:one$/)]);
  expect(runs.filter((r) => r === "several")).toHaveLength(1);
});

test("a member who may not see what others were shown has the call run for them", async () => {
  const call: Call = [Quick, { of: { n: 1 } }];
  const { hub, fill, runs } = await textOf([call]);
  await fill(call);
  await fill(call, { user: "bob" });
  await fill(call, { user: "bob" });
  expect(runs).toEqual(["quick", "quick"]);
  await fill(call, { user: "bob", sees: () => false });
  expect(runs).toHaveLength(3);
  expect(held(hub, "text:a")).toHaveLength(2);
});

test("a call still running when the text no longer names it opens nothing by itself", async () => {
  const slow: Call = [Several, { ids: ["late"], ms: 30 }];
  const quick: Call = [Quick, { of: { n: 1 } }];
  const { hub, fill, write, inside } = await textOf([slow]);
  const before = hub.list();
  const filling = fill(slow, { go: true });
  await new Promise((r) => setTimeout(r, 5));
  await write([quick]);
  await filling;
  expect(inside("text:a")).toEqual([]);
  expect(hub.list()).toEqual(before);
});

test("where a view goes on growing, each of its parts has a limit of its own", async () => {
  const of = (part: string, n: number): Call => [Quick, { of: { n }, part }];
  const first = Array.from({ length: MAX_FILLINGS + 1 }, (_, n) => of("one", n));
  const { fill, inside } = await textOf([...first, of("two", 0)]);
  for (const call of first) await fill(call);
  expect(inside("text:a").filter((id) => id === "(full)")).toHaveLength(1);
  await fill(of("two", 0));
  expect(inside("text:a").filter((id) => id !== "(full)")).toHaveLength(MAX_FILLINGS + 1);
});

test("what a changed text no longer names goes when its slots are next filled", async () => {
  const [a, b]: [Call, Call] = [
    [Quick, { of: { n: 1 } }],
    [Quick, { of: { n: 2 } }],
  ];
  const { hub, fill, write } = await textOf([a]);
  await fill(a);
  await write([b]);
  await fill(b);
  expect(held(hub, "text:a").map(({ data }) => data.result)).toEqual([{ n: 2 }]);
});

test("what a slot's own call shows has no Close in its head", async () => {
  const call: Call = [Headed, {}];
  const { hub, fill, run } = await textOf([call]);
  const parts = async (id: string) => {
    const { port1, port2 } = new MessageChannel();
    hub.serve(port1 as never, { user: "ann", readOnly: false, token: "token-ann" });
    const tab = new Subscriber("tab", port2 as never);
    await tab.until(() => tab.components(id).length);
    port1.close();
    port2.close();
    return tab.components(id).map((c) => c.id);
  };
  await fill(call);
  const [shown] = held(hub, "text:a");
  expect(await parts(shown?.id as string)).toEqual(["root", "head", "head_title"]);
  await run(Headed, {});
  expect(await parts("headed")).toContain("head_close");
});

/** What fragments show in slot `side` of a `test/noted` view of `of`, and how a page has it run. */
async function notedBy(
  args: (of: Json) => Json | undefined,
  { command: shown = Quick as typeof Quick | typeof Noted, twice = false } = {},
) {
  const made = await setup();
  const { registry, scope, hub, run } = made;
  let told = 0;
  const add = (id: string, contributes: Json[]) =>
    contribute(
      registry,
      defineFragment({ id, contributes }) as AnyFragment,
      async () => undefined,
      scope,
    );
  add("host", [
    viewType({
      type: "host/noted",
      data: [],
      slots: () => ({ side: {} }),
      async load() {},
      components: () => [slot("root", "side")],
    }),
    command(Noted, async (ctx, { of }) => ({
      surfaceId: await ctx
        .get(Views)
        .open({ id: `noted:${JSON.stringify(of)}`, type: "host/noted", params: { of } }),
    })),
  ]);
  add("later", [filling(Quick, { slot: "side", title: "Last", order: 9, args: () => undefined })]);
  add("guest", [
    filling(shown as typeof Quick, {
      slot: "side",
      args: ({ params }) => {
        told++;
        return args(params.of);
      },
    }),
  ]);
  if (twice)
    add("other", [
      filling(Quick, { slot: "side", title: "Second", args: () => ({ of: { b: 1 } }) }),
    ]);
  const filled = (id: string): Json[] => (hub.get(id)?.data.surface as Json)?.filled ?? [];
  const fillAll = async (id: string) => {
    for (const { name } of filled(id))
      await hub.fill({ slot: name, in: id }, "ann", {
        known: (c) => registry.command(c),
        run: (c, a, target) => run({ id: c }, a, target),
      });
  };
  return { ...made, filled, fillAll, told: () => told };
}
const Noted = commandToken("host/show", {
  title: "Noted",
  access: "read",
  embed: "at-once",
  input: Any,
  output: Any,
});

test("fragments show what they like in a slot of another's view, each in its own", async () => {
  const { hub, run, runs, filled, fillAll } = await notedBy((of) => ({ of: { a: of } }), {
    twice: true,
  });
  await run(Noted, { of: 1 });
  expect(filled("noted:1").map(({ slot: at, title, call }) => [at, title, call.args])).toEqual([
    ["side", "Quick", { of: { a: 1 } }],
    ["side", "Second", { of: { b: 1 } }],
  ]);
  // nothing runs until a page draws it
  expect(runs).toEqual([]);
  await fillAll("noted:1");
  expect(held(hub, "noted:1").map(({ data }) => data.result)).toEqual([{ a: 1 }, { b: 1 }]);
});

test("a fragment shows nothing where it says so or fails to say, asked again as the view loads", async () => {
  let shows = false;
  const silent = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const { hub, run, filled, fillAll } = await notedBy((of) => {
    if (of === "bad") throw new Error("no");
    return shows ? { of: { a: 1 } } : undefined;
  });
  await run(Noted, { of: "bad" });
  expect(filled('noted:"bad"')).toEqual([]);
  expect(silent).toHaveBeenCalled();
  silent.mockRestore();
  await run(Noted, { of: 1 });
  expect(filled("noted:1")).toEqual([]);
  shows = true;
  await hub.reload("noted:1");
  await fillAll("noted:1");
  expect(held(hub, "noted:1")).toHaveLength(1);
});

test("other arguments show another view; what had nothing to show is asked again as the view loads", async () => {
  let answer: Json = { a: 1 };
  const { hub, run, inside, filled, fillAll } = await notedBy(() => ({ of: answer }));
  await run(Noted, { of: 1 });
  await fillAll("noted:1");
  const [before] = filled("noted:1");
  answer = {};
  await hub.reload("noted:1");
  expect(filled("noted:1")[0].name).not.toBe(before.name);
  await fillAll("noted:1");
  expect(inside("noted:1")).toEqual(["(empty)"]);
  await hub.reload("noted:1");
  expect(inside("noted:1")).toEqual([]);
  answer = { a: 2 };
  await hub.reload("noted:1");
  await fillAll("noted:1");
  expect(held(hub, "noted:1").map(({ data }) => data.result)).toEqual([{ a: 2 }]);
});

test("a command may take the file its text is in, so the same words in two files are two calls", async () => {
  const { hub, registry, run, inside } = await setup();
  const call = [Quick.id, {}];
  for (const name of ["a", "b"]) {
    const id = `text:${name}`;
    await hub.open({ id, type: "test/text", params: { uri: `resource://${name}` } });
    hub.update(id, { calls: [call] });
    await new Promise((r) => setTimeout(r, 0));
  }
  const ran: Json[] = [];
  for (const name of ["a", "b"])
    await hub.fill({ slot: JSON.stringify(call), in: `text:${name}` }, "ann", {
      known: (id) => ({ ...registry.command(id), embedIn: "file" }),
      run: (id, args, target) => {
        ran.push(args);
        return run({ id }, { of: args }, target);
      },
    });
  expect(ran).toEqual([{ file: "resource://a" }, { file: "resource://b" }]);
  expect(inside("text:b")).toHaveLength(1);
});

test("a view that a fragment shows in itself: a line, and no more than so many deep", async () => {
  // the same again
  const same = await notedBy((of) => ({ of }), { command: Noted });
  await same.run(Noted, { of: 1 });
  await same.fillAll("noted:1");
  expect(same.inside("noted:1")).toEqual(["(repeated)"]);
  // another each time
  const { hub, run, inside, fillAll } = await notedBy((of) => ({ of: of + 1 }), { command: Noted });
  await run(Noted, { of: 1 });
  let at = ["noted:1"];
  let deep = 0;
  while (at.length && !at[0]?.startsWith("(") && deep < 10) {
    await fillAll(at[0] as string);
    at = inside(at[0] as string);
    deep++;
  }
  expect(at).toEqual(["(deep)"]);
  expect(hub.list()).toHaveLength(MAX_DEPTH + 2);
});

test("what a fragment shows takes no room from what the view's own calls show", async () => {
  const { hub, run, filled, fillAll } = await notedBy(() => ({ of: { a: 1 } }));
  await run(Noted, { of: 1 });
  const [guest] = filled("noted:1");
  expect(guest).toBeDefined();
  await fillAll("noted:1");
  await run(ShowPage, { page: "a" }, { slot: "side", in: "noted:1" });
  // one in the view's own slot, one in the guest's
  expect(held(hub, "noted:1")).toHaveLength(2);
});

test("a fragment fills a slot with a command once", () => {
  const twice = () => {
    const it = filling(Quick, { slot: "side", args: () => ({}) });
    contribute(
      new Registry(),
      defineFragment({ id: "x", contributes: [it, it] }) as AnyFragment,
      async () => undefined,
      {} as CommandScope,
    );
  };
  expect(twice).toThrow(/fills slot "side" twice/);
});

test("a file is the same one in its editor and where it is only shown", () => {
  const uri = "resource://notes/a.md";
  const key = viewKey({ id: `file:${uri}`, params: { uri } });
  expect(viewKey({ id: `editor:${uri}`, params: { uri } })).toBe(key);
  expect(viewKey({ id: `editor:${uri}#x/rich`, params: { uri } })).toBe(key);
  expect(viewKey({ id: "file:resource://notes/b.md", params: { uri } })).not.toBe(key);
});
