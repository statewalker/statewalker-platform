// Seam 1 (statewalker-root#732, #734): the app runtime in process. The tests drive the public
// surfaces only: attach, commands, adapter lookups on Workspace / Project / Resource, and the
// runtime configuration stored. They reproduce the app-runtime scenario (statewalker-root
// subjects/platform/research/app-runtime-scenario) with lazy stand-ins and per-fragment contexts.

import { beforeEach, describe, expect, it } from "vitest";
import { loadRuntimeConfiguration, type RuntimeCatalog } from "../src/index.js";
import { ContributionRemoved } from "../src/runtime.js";
import {
  CLOCK,
  calls,
  clockModule,
  FILES,
  FileContent,
  Folder,
  filesModule,
  MARKDOWN,
  Markdown,
  markdownModule,
  ProjectTodos,
  resetCalls,
  Stale,
  TODOS,
  TodosDebug,
  TodosInstance,
  todosModule,
  WorkspaceTodos,
} from "./app-runtime-fixtures.js";
import { catalogFragment, createHarness, feature } from "./app-runtime-harness.js";

const APP = "org.example.app-notes";
const README = "/notes/readme.md";

const SEED = {
  [README]: "# Notes\n## Today\n- [ ] buy milk\n- [x] call Bob\n- [ ] write ADR",
  "/notes/logo.png": "<binary>",
  "/work/plan.md": "# Plan\n- [ ] ship prototype",
};

/** The notes application: files and markdown; todos beside them. */
function notesCatalog(options: { stale?: boolean; eagerClock?: boolean } = {}): RuntimeCatalog {
  return {
    features: [
      feature({
        id: APP,
        version: "1.0.0",
        brand: { name: "Notes" },
        includes: [
          { fragment: FILES },
          { fragment: MARKDOWN },
          { fragment: TODOS },
          ...(options.eagerClock ? [{ fragment: CLOCK }] : []),
        ],
      }),
    ],
    fragments: [
      catalogFragment(FILES, {
        commands: [
          { id: "files/read" },
          { id: "files/write" },
          ...(options.stale ? [{ id: "files/stale" }] : []),
        ],
        adapters: [
          { token: FileContent.adapterId, level: "resource" },
          { token: Folder.adapterId, level: "project" },
          ...(options.stale ? [{ token: Stale.adapterId, level: "resource" }] : []),
        ],
      }),
      catalogFragment(MARKDOWN, {
        requires: { [FILES]: "^1.0.0" },
        commands: [{ id: "markdown/outline" }],
        adapters: [{ token: Markdown.adapterId, level: "resource", when: { name: "*.md" } }],
      }),
      catalogFragment(TODOS, {
        requires: { [FILES]: "^1.0.0", [MARKDOWN]: "^1.0.0" },
        instance: true,
        commands: [{ id: "todos/complete" }],
        adapters: [
          { token: ProjectTodos.adapterId, level: "project" },
          { token: WorkspaceTodos.adapterId, level: "workspace" },
        ],
      }),
      catalogFragment(CLOCK, { activation: "eager", commands: [{ id: "clock/now" }] }),
    ],
  };
}

function scenario(options: { stale?: boolean; eagerClock?: boolean } = {}) {
  return createHarness({
    catalog: notesCatalog(options),
    application: { id: APP },
    modules: {
      [FILES]: filesModule,
      [MARKDOWN]: markdownModule,
      [TODOS]: todosModule,
      [CLOCK]: clockModule,
    },
    instances: { [TODOS]: TodosInstance },
    files: SEED,
  });
}

async function resource(workspace: { getResource(path: string): Promise<unknown> }, path: string) {
  const r = (await workspace.getResource(path)) as Awaited<
    ReturnType<import("@statewalker/workspace.core").Workspace["getResource"]>
  >;
  if (!r) throw new Error(`No resource ${path}`);
  return r;
}

beforeEach(resetCalls);

describe("seam 1: attach, commands and adapters at three levels", () => {
  it("attaches with no identity and receives the fragments' snapshot", async () => {
    const h = await scenario();
    const session = await h.runtime.attach();
    expect(session.id).toBe("john-smith/notes");
    expect(session.fragments.map((f) => f.id)).toEqual([FILES, MARKDOWN, TODOS]);
    expect(session.fragments.find((f) => f.id === MARKDOWN)?.snapshot.commands).toEqual([
      { id: "markdown/outline" },
    ]);
  });

  it("composes adapters in process on resources, projects and the workspace", async () => {
    const h = await scenario();
    const { workspace } = await h.runtime.attach();

    const readme = await resource(workspace, README);
    expect(await readme.requireAdapter(Markdown).outline()).toEqual(["Notes", "Today"]);
    // An adapter appears only where it applies.
    expect((await resource(workspace, "/notes/logo.png")).getAdapter(Markdown)).toBeNull();

    const notes = await workspace.getProject("notes");
    expect((await notes?.requireAdapter(ProjectTodos).open())?.map((t) => t.text)).toEqual([
      "buy milk",
      "write ADR",
    ]);
    expect((await workspace.requireAdapter(WorkspaceTodos).open()).map((t) => t.text)).toEqual([
      "buy milk",
      "write ADR",
      "ship prototype",
    ]);
  });

  it("chains a command across fragments through the command registry", async () => {
    const h = await scenario();
    const session = await h.runtime.attach();
    const left = await session.call("todos/complete", { path: README, text: "buy milk" });
    expect(left).toBe(1);
    expect(await session.call("files/read", { path: README })).toContain("- [x] buy milk");
    expect(await session.call("markdown/outline", { path: README })).toEqual(["Notes", "Today"]);
  });

  it("refuses an unknown command", async () => {
    const h = await scenario();
    const session = await h.runtime.attach();
    await expect(session.call("nobody/here")).rejects.toThrow(/nobody\/here/);
  });
});

describe("seam 1: sleep and wake", () => {
  it("keeps files and an instance's own state across sleep, and fragments register again", async () => {
    const h = await scenario();
    const before = await h.runtime.attach();
    await before.call("todos/complete", { path: README, text: "buy milk" });
    expect(calls.init.get(TODOS)).toBe(1);

    h.sleep();
    const after = await h.runtime.attach();
    expect(after.workspace).not.toBe(before.workspace);
    const todos = after.workspace.requireAdapter(WorkspaceTodos);
    expect(await todos.completedCount()).toBe(1);
    expect((await todos.open()).map((t) => t.text)).toEqual(["write ADR", "ship prototype"]);
    expect(calls.init.get(TODOS)).toBe(2);
    // The instance was evicted with the app runtime and came back over its storage.
    const instance = `john-smith/notes/${TODOS}`;
    expect(h.instancesCreated).toEqual([instance, instance]);
  });

  it("wakes a new app runtime object over the same storage after a restart", async () => {
    const h = await scenario();
    await (await h.runtime.attach()).call("todos/complete", { path: README, text: "write ADR" });
    h.restart();
    const session = await h.runtime.attach();
    expect(await session.workspace.requireAdapter(WorkspaceTodos).completedCount()).toBe(1);
    expect(await session.call("files/read", { path: README })).toContain("- [x] write ADR");
  });
});

describe("seam 1: lazy stand-ins and eager activation", () => {
  it("does not call a lazy fragment's init until its contribution is used", async () => {
    const h = await scenario();
    const { workspace } = await h.runtime.attach();
    expect(calls.init.size).toBe(0);

    // getAdapter stays synchronous: it returns the stand-in at once, without loading anything.
    const markdown = (await resource(workspace, README)).getAdapter(Markdown);
    expect(markdown).not.toBeNull();
    expect(calls.init.size).toBe(0);

    expect(await markdown?.outline()).toEqual(["Notes", "Today"]);
    expect(calls.init.get(MARKDOWN)).toBe(1);
    expect(calls.init.get(FILES)).toBe(1); // markdown read through files' FileContent
    expect(calls.init.has(TODOS)).toBe(false);
    expect(h.links).toEqual([]); // no instance was reached
  });

  it("calls an eager fragment's init at wake", async () => {
    const h = await scenario({ eagerClock: true });
    const session = await h.runtime.attach();
    expect(calls.init.get(CLOCK)).toBe(1);
    expect(calls.init.has(FILES)).toBe(false);
    expect(await session.call("clock/now")).toBe("tick");
    expect(calls.init.get(CLOCK)).toBe(1);
  });

  it("activates a fragment once, however many stand-ins are used at the same time", async () => {
    const h = await scenario();
    const session = await h.runtime.attach();
    await Promise.all([
      session.call("files/read", { path: README }),
      session.call("files/read", { path: "/work/plan.md" }),
    ]);
    expect(calls.init.get(FILES)).toBe(1);
  });
});

describe("seam 1: links to fragment instances", () => {
  it("links an instance on its first call, and rebuilds the link after an error", async () => {
    const h = await scenario();
    const { workspace } = await h.runtime.attach();
    const todos = workspace.requireAdapter(WorkspaceTodos);
    expect(h.links).toEqual([]);
    expect(await todos.completedCount()).toBe(0);
    expect(await todos.completedCount()).toBe(0);
    expect(h.links).toHaveLength(1);

    h.breakLinks();
    await expect(todos.completedCount()).rejects.toThrow(/broken/);
    expect(await todos.completedCount()).toBe(0);
    expect(h.links).toEqual([
      "john-smith/notes/org.example.fragment-todos",
      "john-smith/notes/org.example.fragment-todos",
    ]);
  });

  it("refuses ctx.call for a fragment that has no instance", async () => {
    const PLAIN = "org.example.fragment-plain";
    const h = await createHarness({
      catalog: {
        features: [],
        fragments: [catalogFragment(PLAIN, { commands: [{ id: "plain/own" }] })],
      },
      overlay: { fragments: { add: [{ id: PLAIN }] } },
      modules: {
        [PLAIN]: { init: (ctx) => void ctx.commands.register("plain/own", () => ctx.call("x")) },
      },
    });
    const session = await h.runtime.attach();
    await expect(session.call("plain/own")).rejects.toThrow(/no fragment instance/);
  });
});

describe("seam 1: deactivation undoes every registration", () => {
  it("removes what init registered, declared or not, and brings the stand-ins back", async () => {
    const h = await scenario();
    const session = await h.runtime.attach();
    const { workspace } = session;
    expect(await workspace.requireAdapter(WorkspaceTodos).open()).toHaveLength(3);
    expect(await session.call("todos/debug")).toBe("debug"); // registered, not in the snapshot
    expect(await workspace.requireAdapter(TodosDebug).ping()).toBe("pong");

    await h.runtime.deactivate(TODOS);
    expect(calls.cleanup.get(TODOS)).toBe(1);
    await expect(session.call("todos/debug")).rejects.toThrow(/todos\/debug/);
    expect(workspace.getAdapter(TodosDebug)).toBeNull();

    // The declared contributions are stand-ins again: using one activates the fragment anew.
    expect(await workspace.requireAdapter(WorkspaceTodos).open()).toHaveLength(3);
    expect(calls.init.get(TODOS)).toBe(2);
  });

  it("removes the event listeners a fragment added", async () => {
    const LISTENER = "org.example.fragment-listener";
    const seen: unknown[] = [];
    const h = await createHarness({
      catalog: {
        features: [],
        fragments: [catalogFragment(LISTENER, { commands: [{ id: "listener/emit" }] })],
      },
      overlay: { fragments: { add: [{ id: LISTENER }] } },
      modules: {
        [LISTENER]: {
          init: (ctx) => {
            ctx.events.on("ping", (payload) => seen.push(payload));
            ctx.commands.register("listener/emit", (input) => ctx.events.emit("ping", input));
          },
        },
      },
    });
    const session = await h.runtime.attach();
    const received: unknown[] = [];
    session.on("ping", (payload) => received.push(payload));
    await session.call("listener/emit", 1);
    await h.runtime.deactivate(LISTENER);
    await session.call("listener/emit", 2); // activates it again: one listener, not two
    expect(seen).toEqual([1, 2]);
    expect(received).toEqual([1, 2]);
  });
});

describe("seam 1: events reach the host, for attached clients", () => {
  it("hands every event to the host's publish, before and after a sleep", async () => {
    const EMITTER = "org.example.fragment-emitter";
    const h = await createHarness({
      catalog: {
        features: [],
        fragments: [catalogFragment(EMITTER, { commands: [{ id: "emitter/emit" }] })],
      },
      overlay: { fragments: { add: [{ id: EMITTER }] } },
      modules: {
        [EMITTER]: {
          init: (ctx) => {
            ctx.commands.register("emitter/emit", (input) =>
              ctx.events.emit("resource-changed", input),
            );
          },
        },
      },
    });
    await h.runtime.call("emitter/emit", { path: "/a.md" });
    h.sleep();
    await h.runtime.call("emitter/emit", { path: "/b.md" });
    h.restart();
    await h.runtime.call("emitter/emit", { path: "/c.md" });
    expect(h.published).toEqual([
      { type: "resource-changed", payload: { path: "/a.md" } },
      { type: "resource-changed", payload: { path: "/b.md" } },
      { type: "resource-changed", payload: { path: "/c.md" } },
    ]);
  });
});

describe("seam 1: a use while a fragment is being deactivated", () => {
  it("waits for the deactivation, then activates the fragment anew", async () => {
    const SLOW = "org.example.fragment-slow";
    abstract class Tok {
      static readonly adapterId = `${SLOW}/Tok`;
      abstract ping(): Promise<string>;
    }
    const factory = () => ({ ping: async () => "real" });
    let inits = 0;
    const h = await createHarness({
      catalog: {
        features: [],
        fragments: [
          catalogFragment(SLOW, { adapters: [{ token: Tok.adapterId, level: "workspace" }] }),
        ],
      },
      overlay: { fragments: { add: [{ id: SLOW }] } },
      modules: {
        [SLOW]: {
          init: (ctx) => {
            inits += 1;
            ctx.adapters.register("workspace", Tok, factory);
            return () => new Promise<void>((resolve) => setTimeout(resolve, 20));
          },
        },
      },
    });
    const { workspace } = await h.runtime.attach();
    const tok = workspace.requireAdapter(Tok);
    expect(await tok.ping()).toBe("real");

    const deactivating = h.runtime.deactivate(SLOW);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await tok.ping()).toBe("real"); // used during the cleanup
    await deactivating;

    expect(inits).toBe(2);
    expect(await tok.ping()).toBe("real");
    expect(await workspace.requireAdapter(Tok).ping()).toBe("real");
  });
});

describe("seam 1: a contribution gone from the fragment's code", () => {
  it("fails with ContributionRemoved once, then is gone, also from the stored snapshot", async () => {
    const h = await scenario({ stale: true });
    const session = await h.runtime.attach();
    const readme = await resource(session.workspace, README);

    const stale = readme.getAdapter(Stale);
    expect(stale).not.toBeNull();
    const error = await stale?.ping().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ContributionRemoved);
    expect(error).toMatchObject({ fragment: FILES, contribution: Stale.adapterId });
    expect(readme.getAdapter(Stale)).toBeNull();

    await expect(session.call("files/stale")).rejects.toBeInstanceOf(ContributionRemoved);
    const second = await session.call("files/stale").catch((e: unknown) => e);
    expect(second).not.toBeInstanceOf(ContributionRemoved);
    expect(String(second)).toMatch(/files\/stale/);

    const stored = await loadRuntimeConfiguration(h.storage);
    const files = stored?.resolved.fragments.find((f) => f.id === FILES);
    expect(files?.snapshot.commands).toEqual([{ id: "files/read" }, { id: "files/write" }]);
    expect(files?.snapshot.adapters).toEqual([
      { token: FileContent.adapterId, level: "resource" },
      { token: Folder.adapterId, level: "project" },
    ]);

    h.restart();
    const next = await h.runtime.attach();
    expect((await resource(next.workspace, README)).getAdapter(Stale)).toBeNull();
  });
});
