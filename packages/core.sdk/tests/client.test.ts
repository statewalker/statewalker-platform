// Client attach (statewalker/statewalker-root#739): a client builds its own Workspace from the
// runtime's snapshot, with the same tokens; its adapters come from the fragments' client halves,
// local or proxied over the runtime's commands; events keep it current.

import { describe, expect, test } from "vitest";
import {
  type AttachSnapshot,
  attachWorkspace,
  isRuntimeEvent,
  proxyCommand,
  type RuntimeLink,
  snapshotOf,
} from "../src/client.js";
import { provide } from "../src/fragment.js";
import { Registry } from "../src/registry.js";
import { Content } from "../src/runtime-api.js";
import { s } from "../src/schema.js";
import { adapterToken, commandToken } from "../src/tokens.js";
import { Workspace } from "../src/workspace.js";

const Words = adapterToken<{ count(): Promise<number> }>("x.words/count");
const CountWords = commandToken("x.words/count", {
  title: "Count",
  access: "read",
  input: s.json<{ uri: string }>({ type: "object" }),
  output: s.json<number>({}),
});

/** A runtime as a client sees it: commands by id, and bytes by URI. */
function fakeRuntime(files: Record<string, string>) {
  const runs: { command: string; args: unknown }[] = [];
  const link: RuntimeLink = {
    async run(command, args) {
      runs.push({ command, args });
      if (command !== CountWords.id) throw new Error(`No command "${command}"`);
      const { uri } = args as { uri: string };
      return (files[uri] ?? "").split(/\s+/).filter(Boolean).length;
    },
    content: {
      read: async (uri) => (uri in files ? new TextEncoder().encode(files[uri]) : undefined),
      write: async (uri, bytes) => {
        files[uri] = new TextDecoder().decode(bytes);
      },
    },
  };
  return { link, runs };
}

const snapshot = (): AttachSnapshot => ({
  id: "alice/notes",
  mounts: ["notes"],
  providers: [],
  commands: [{ id: CountWords.id, source: "x.words", access: "read" }],
  clients: [],
});

/** The client half of fragment x.words: its adapter runs the runtime's command. */
const wordsHalf = {
  id: "x.words",
  contributes: (link: RuntimeLink) => {
    const count = proxyCommand(link, CountWords);
    return [
      provide(Words, {
        level: "resource",
        mime: ["text/markdown"],
        create: (resource) => ({
          count: () => resource.memo("x.words/count", () => count({ uri: resource.uri })),
        }),
      }),
    ];
  },
};

describe("snapshotOf", () => {
  test("lists the registry's providers and commands as data", () => {
    const registry = new Registry();
    registry.add({
      id: Words.id,
      level: "resource",
      source: "x.words",
      mime: ["text/markdown"],
      create: () => ({}),
    });
    registry.addCommand({
      id: CountWords.id,
      source: "x.words",
      access: "read",
      expose: [],
      run: async () => 0,
    });
    const s = snapshotOf(registry, { id: "alice/notes", mounts: ["notes"], clients: [] });
    expect(s.providers).toEqual([
      { id: Words.id, level: "resource", source: "x.words", mime: ["text/markdown"] },
    ]);
    expect(s.commands).toEqual([{ id: CountWords.id, source: "x.words", access: "read" }]);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s); // JSON all through
  });
});

describe("attachWorkspace", () => {
  test("the same tokens resolve on the client: a half's adapter proxies a command", async () => {
    const { link, runs } = fakeRuntime({ "resource://notes/a.md": "one two three" });
    const attached = attachWorkspace(snapshot(), link, [wordsHalf]);
    expect(attached.workspace).toBeInstanceOf(Workspace);
    const a = attached.workspace.resource("resource://notes/a.md");
    expect(await a.require(Words).count()).toBe(3);
    expect(runs).toEqual([{ command: CountWords.id, args: { uri: "resource://notes/a.md" } }]);
    // not offered for another type
    expect(attached.workspace.resource("resource://notes/b.png").get(Words)).toBeUndefined();
  });

  test("a resource's bytes come through the runtime's content route", async () => {
    const files = { "resource://notes/a.md": "hello" };
    const { link } = fakeRuntime(files);
    const { workspace } = attachWorkspace(snapshot(), link, []);
    const a = workspace.resource("resource://notes/a.md");
    expect(new TextDecoder().decode(await a.require(Content).bytes())).toBe("hello");
    await a.require(Content).write(new TextEncoder().encode("bye"));
    expect(files["resource://notes/a.md"]).toBe("bye");
  });

  test("a resource-changed event recomputes what was memoized and tells the listeners", async () => {
    const files = { "resource://notes/a.md": "one two" };
    const { link, runs } = fakeRuntime(files);
    const attached = attachWorkspace(snapshot(), link, [wordsHalf]);
    const a = attached.workspace.resource("resource://notes/a.md");
    expect(await a.require(Words).count()).toBe(2);
    expect(await a.require(Words).count()).toBe(2);
    expect(runs).toHaveLength(1); // memoized
    const heard: string[] = [];
    attached.workspace.onChange((uri) => heard.push(uri));
    files["resource://notes/a.md"] = "one two three four";
    attached.apply({ type: "resource-changed", uri: "resource://notes/a.md" });
    expect(heard).toEqual(["resource://notes/a.md"]);
    expect(await a.require(Words).count()).toBe(4);
    expect(runs).toHaveLength(2);
  });

  test("reset: after missed events (a reconnect), every resource recomputes", async () => {
    const files = { "resource://notes/a.md": "one", "resource://notes/b.md": "one two" };
    const { link, runs } = fakeRuntime(files);
    const attached = attachWorkspace(snapshot(), link, [wordsHalf]);
    const count = (uri: string) => attached.workspace.resource(uri).require(Words).count();
    expect(await count("resource://notes/a.md")).toBe(1);
    expect(await count("resource://notes/b.md")).toBe(2);
    files["resource://notes/a.md"] = "one two three"; // its event was missed
    const heard: string[] = [];
    attached.workspace.onChange((uri) => heard.push(uri));
    attached.reset();
    expect(heard.sort()).toEqual(["resource://notes/a.md", "resource://notes/b.md"]);
    expect(await count("resource://notes/a.md")).toBe(3);
    expect(runs).toHaveLength(3);
  });

  test("a client half contributes adapters only", () => {
    const { link } = fakeRuntime({});
    const bad = {
      id: "x.words",
      contributes: () => [{ kind: "command", id: "x.words/c", run: async () => 0 }] as never,
    };
    expect(() => attachWorkspace(snapshot(), link, [bad])).toThrow(/adapters only/);
  });
});

test("isRuntimeEvent", () => {
  expect(isRuntimeEvent({ type: "resource-changed", uri: "resource://n/a.md" })).toBe(true);
  expect(isRuntimeEvent({ type: "resource-changed" })).toBe(false);
  expect(isRuntimeEvent({ surfaceUpdate: {} })).toBe(false);
  expect(isRuntimeEvent(null)).toBe(false);
});
