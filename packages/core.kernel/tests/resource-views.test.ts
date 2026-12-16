// Resource views (statewalker/statewalker-root#705): `resource+<view>://…?params`, opened through
// `resource.view(name, params).open()`. What these tests pin down:
//   - the provider is the best by priority that does not decline; a declining one passes to the next;
//   - a view may open other views of the same resource (a chain), through the context it gets;
//     a cycle is an error, never a hang;
//   - a provider may ask the kernel to cache its result (`cache: true`): one computation per
//     (view, params, resource version, registry revision), shared while in flight, a failure not
//     kept;
//   - an editor (any provider) may declare the views it needs (`needs`): it is offered only for
//     resources that have them.

import { describe, expect, test } from "vitest";
import { provide } from "../src/fragment.js";
import { Registry } from "../src/registry.js";
import { adapterToken, type View, type ViewContext, viewToken } from "../src/tokens.js";
import { type Resource, Workspace } from "../src/workspace.js";

const workspace = () => new Workspace({ id: "t/w", registry: new Registry(), projects: ["p"] });

const Text = viewToken<string>("text");
const Upper = viewToken<string>("upper");
const Exclaimed = viewToken<string>("exclaimed");

/** A text view over an in-memory file, counting its reads. */
function files(ws: Workspace) {
  const content = new Map<string, string>();
  const reads = { n: 0 };
  ws.registry.add({
    ...provide(adapterToken<View<string>>("t/text"), {
      level: "resource",
      mime: ["text/*"],
      view: Text,
      cache: true,
      create: (r: Resource) => ({
        open: async () => {
          reads.n++;
          return content.get(r.path) ?? "";
        },
      }),
    }),
    source: "files",
  });
  const write = (r: Resource, text: string) => {
    content.set(r.path, text);
    r.changed();
  };
  return { reads, write };
}

const add = (ws: Workspace, source: string, c: ReturnType<typeof provide>) =>
  ws.registry.add({ ...c, source });

describe("views: providers", () => {
  test("the best provider that does not decline answers; a declining one passes", async () => {
    const ws = workspace();
    const r = ws.project("p").resource("a.txt");
    const T = adapterToken<View<string>>("t/upper");
    add(
      ws,
      "a",
      provide(T, { level: "resource", view: Upper, create: () => ({ open: async () => "low" }) }),
    );
    add(
      ws,
      "b",
      provide(adapterToken<View<string>>("t/upper-2"), {
        level: "resource",
        view: Upper,
        priority: 10,
        create: () => undefined, // declines: not this resource
      }),
    );
    expect(await r.view(Upper).open()).toBe("low");
  });

  test("a resource lists the views it offers, once each", () => {
    const ws = workspace();
    files(ws);
    add(
      ws,
      "a",
      provide(adapterToken<View<string>>("t/upper"), {
        level: "resource",
        view: Upper,
        create: () => ({ open: async () => "" }),
      }),
    );
    add(
      ws,
      "b",
      provide(adapterToken<View<string>>("t/upper-b"), {
        level: "resource",
        view: Upper,
        create: () => ({ open: async () => "" }),
      }),
    );
    expect(ws.project("p").resource("a.txt").views()).toEqual(["text", "upper"]);
    expect(ws.project("p").resource("a.png").views()).toEqual(["upper"]);
  });
});

describe("views: chains", () => {
  const chain = (ws: Workspace) => {
    add(
      ws,
      "u",
      provide(adapterToken<View<string>>("t/upper"), {
        level: "resource",
        view: Upper,
        cache: true,
        create: () => ({ open: async (_p, ctx) => (await ctx.open(Text)).toUpperCase() }),
      }),
    );
    add(
      ws,
      "e",
      provide(adapterToken<View<string>>("t/exclaimed"), {
        level: "resource",
        view: Exclaimed,
        create: () => ({
          open: async ({ n = "1" } = {}, ctx) => `${await ctx.open(Upper)}${"!".repeat(Number(n))}`,
        }),
      }),
    );
  };

  test("a view opens another view of the same resource: text -> upper -> exclaimed", async () => {
    const ws = workspace();
    const { write } = files(ws);
    chain(ws);
    const r = ws.project("p").resource("a.txt");
    write(r, "hi");
    expect(await r.view(Exclaimed, { n: "3" }).open()).toBe("HI!!!");
    expect(
      await (ws.resolve("resource+exclaimed://p/a.txt?n=2") as { open(): Promise<string> }).open(),
    ).toBe("HI!!");
  });

  test("a cycle is an error naming the chain, not a hang", async () => {
    const ws = workspace();
    const A = viewToken<string>("a");
    const B = viewToken<string>("b");
    add(
      ws,
      "x",
      provide(adapterToken<View<string>>("t/a"), {
        level: "resource",
        view: A,
        create: () => ({ open: (_p, ctx) => ctx.open(B) }),
      }),
    );
    add(
      ws,
      "x",
      provide(adapterToken<View<string>>("t/b"), {
        level: "resource",
        view: B,
        create: () => ({ open: (_p, ctx) => ctx.open(A) }),
      }),
    );
    await expect(ws.project("p").resource("a.txt").view(A).open()).rejects.toThrow(
      "View cycle on resource://p/a.txt: a -> b -> a",
    );
  });

  test("a higher-priority provider of a link replaces it for every chain that uses it", async () => {
    const ws = workspace();
    const { write } = files(ws);
    chain(ws);
    const r = ws.project("p").resource("a.txt");
    write(r, "hi");
    expect(await r.view(Exclaimed).open()).toBe("HI!");
    add(
      ws,
      "better",
      provide(adapterToken<View<string>>("t/upper-better"), {
        level: "resource",
        view: Upper,
        priority: 5,
        create: () => ({ open: async (_p, ctx) => `<${(await ctx.open(Text)).toUpperCase()}>` }),
      }),
    );
    expect(await r.view(Exclaimed).open()).toBe("<HI>!");
  });
});

describe("views: caching and invalidation", () => {
  test("a cached view computes once per (params, version); a change recomputes the chain", async () => {
    const ws = workspace();
    const { reads, write } = files(ws);
    let uppers = 0;
    add(
      ws,
      "u",
      provide(adapterToken<View<string>>("t/upper"), {
        level: "resource",
        view: Upper,
        cache: true,
        create: () => ({
          open: async ({ x = "" } = {}, ctx) => {
            uppers++;
            return (await ctx.open(Text)).toUpperCase() + x;
          },
        }),
      }),
    );
    const r = ws.project("p").resource("a.txt");
    write(r, "one");
    const [a, b] = await Promise.all([r.view(Upper).open(), r.view(Upper).open()]); // shared in flight
    expect([a, b, await r.view(Upper).open()]).toEqual(["ONE", "ONE", "ONE"]);
    expect([uppers, reads.n]).toEqual([1, 1]);
    expect(await r.view(Upper, { x: "?" }).open()).toBe("ONE?"); // other params: other entry
    expect([uppers, reads.n]).toEqual([2, 1]); // ...over the same cached text

    write(r, "two");
    expect(await r.view(Upper).open()).toBe("TWO");
    expect([uppers, reads.n]).toEqual([3, 2]);
  });

  test("a view without `cache` computes every time (its result may depend on more than the file)", async () => {
    const ws = workspace();
    let theme = "light";
    let n = 0;
    add(
      ws,
      "h",
      provide(adapterToken<View<string>>("t/html"), {
        level: "resource",
        view: viewToken<string>("html"),
        create: () => ({ open: async () => `${theme}:${++n}` }),
      }),
    );
    const r = ws.project("p").resource("a.md");
    expect(await r.view("html").open()).toBe("light:1");
    theme = "dark"; // a setting, not the file
    expect(await r.view("html").open()).toBe("dark:2");
  });

  test("installing or removing a provider invalidates cached results", async () => {
    const ws = workspace();
    const { write } = files(ws);
    const r = ws.project("p").resource("a.txt");
    write(r, "hi");
    expect(await r.view(Text).open()).toBe("hi");
    const remove = add(
      ws,
      "loud",
      provide(adapterToken<View<string>>("t/text-loud"), {
        level: "resource",
        view: Text,
        priority: 1,
        cache: true,
        create: () => ({ open: async () => "HI" }),
      }),
    );
    expect(await r.view(Text).open()).toBe("HI");
    remove();
    expect(await r.view(Text).open()).toBe("hi");
  });

  test("a failure is not cached", async () => {
    const ws = workspace();
    let fail = true;
    add(
      ws,
      "f",
      provide(adapterToken<View<string>>("t/flaky"), {
        level: "resource",
        view: Upper,
        cache: true,
        create: () => ({
          open: async () => {
            if (fail) throw new Error("storage away");
            return "ok";
          },
        }),
      }),
    );
    const r = ws.project("p").resource("a.txt");
    await expect(r.view(Upper).open()).rejects.toThrow("storage away");
    fail = false;
    expect(await r.view(Upper).open()).toBe("ok");
  });

  test("a result computed while the file changed is not served for the new version", async () => {
    const ws = workspace();
    const { write } = files(ws);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    add(
      ws,
      "s",
      provide(adapterToken<View<string>>("t/slow"), {
        level: "resource",
        view: Upper,
        cache: true,
        create: () => ({
          open: async (_p, ctx) => {
            const text = await ctx.open(Text);
            await gate;
            return text.toUpperCase();
          },
        }),
      }),
    );
    const r = ws.project("p").resource("a.txt");
    write(r, "old");
    const first = r.view(Upper).open();
    await new Promise((x) => setTimeout(x, 0));
    write(r, "new");
    release();
    expect(await first).toBe("OLD");
    expect(await r.view(Upper).open()).toBe("NEW");
  });
});

describe("views: editors pick views", () => {
  const Editor = viewToken<string>("editor");
  test("a provider that needs views is offered only where they exist", () => {
    const ws = workspace();
    files(ws); // text/* has a text view
    add(
      ws,
      "code",
      provide(adapterToken<View<string>>("t/code-editor"), {
        level: "resource",
        view: Editor,
        needs: [Text],
        create: () => ({ open: async () => "code" }),
      }),
    );
    const editors = (path: string) =>
      ws
        .project("p")
        .resource(path)
        .list()
        .filter((p) => p.view === "editor")
        .map((p) => p.id);
    expect(editors("a.txt")).toEqual(["t/code-editor"]);
    expect(editors("a.png")).toEqual([]);
    // a fragment that gives PNGs a text view (say, their metadata) makes them editable as text
    add(
      ws,
      "png",
      provide(adapterToken<View<string>>("t/png-text"), {
        level: "resource",
        mime: ["image/png"],
        view: Text,
        create: () => ({ open: async () => "PNG 1x1" }),
      }),
    );
    expect(editors("a.png")).toEqual(["t/code-editor"]);
  });

  test("a view's context is typed by the token", async () => {
    const ws = workspace();
    const Num = viewToken<number>("num");
    add(
      ws,
      "n",
      provide(adapterToken<View<number>>("t/num"), {
        level: "resource",
        view: Num,
        create: () => ({ open: async () => 41 }),
      }),
    );
    const open = async (ctx: ViewContext) => (await ctx.open(Num)) + 1; // a number, by the token
    add(
      ws,
      "m",
      provide(adapterToken<View<number>>("t/num-plus"), {
        level: "resource",
        view: viewToken<number>("plus"),
        create: () => ({ open: (_p, ctx) => open(ctx) }),
      }),
    );
    expect(await ws.project("p").resource("x").view("plus").open()).toBe(42);
  });
});

test("a view's URI names the project's mount point, so it resolves back to the view", async () => {
  const ws = new Workspace({
    id: "t/w",
    registry: new Registry(),
    projects: [{ name: "p1", mountPoint: "cloud/team" }],
  });
  ws.registry.add({
    ...provide(adapterToken<View<string>>("t/upper"), {
      level: "resource",
      view: Upper,
      create: (r) => ({ open: async () => r.path }),
    }),
    source: "u",
  });
  const view = ws.resource("resource://cloud/team/a.txt").view(Upper, { x: "1" });
  expect(view.uri).toBe("resource+upper://cloud/team/a.txt?x=1");
  expect(await (ws.resolve(view.uri) as typeof view).open()).toBe("a.txt");
});

test("a fragment may require a view: some provider of that view name must be there", async () => {
  const { checkRequires, defineFragment } = await import("../src/fragment.js");
  const registry = new Registry();
  const needsText = defineFragment({ id: "org.x.needs", version: "1.0.0", requires: [Text] });
  expect(() => checkRequires(registry, [needsText])).toThrow('requires view "text"');
  registry.add({
    ...provide(adapterToken<View<string>>("org.x.files/text"), {
      level: "resource",
      view: Text,
      create: () => ({ open: async () => "" }),
    }),
    source: "org.x.files",
  });
  expect(() => checkRequires(registry, [needsText])).not.toThrow();
});

test("cached views that form a cycle fail when opened at once from both ends, never hang", async () => {
  const ws = workspace();
  const A = viewToken<string>("a");
  const B = viewToken<string>("b");
  const tick = () => new Promise((r) => setTimeout(r, 0));
  ws.registry.add({
    ...provide(adapterToken<View<string>>("t/a"), {
      level: "resource",
      view: A,
      cache: true,
      create: () => ({ open: async (_p, ctx) => (await tick(), ctx.open(B)) }),
    }),
    source: "x",
  });
  ws.registry.add({
    ...provide(adapterToken<View<string>>("t/b"), {
      level: "resource",
      view: B,
      cache: true,
      create: () => ({ open: async (_p, ctx) => (await tick(), ctx.open(A)) }),
    }),
    source: "x",
  });
  const r = ws.project("p").resource("a.txt");
  const settled = await Promise.race([
    Promise.allSettled([r.view(A).open(), r.view(B).open()]),
    new Promise((resolve) => setTimeout(() => resolve("hung"), 500)),
  ]);
  expect(settled).not.toBe("hung");
  for (const s of settled as PromiseSettledResult<string>[]) {
    expect(s.status).toBe("rejected");
    expect(String((s as PromiseRejectedResult).reason)).toMatch(
      /View cycle on resource:\/\/p\/a.txt/,
    );
  }
});
