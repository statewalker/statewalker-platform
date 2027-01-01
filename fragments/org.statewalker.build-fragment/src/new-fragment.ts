// A new fragment (statewalker/statewalker-root#1179): a command, a server part that keeps a list, a view
// that shows it, and a test.

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** Its files, by their path. */
export const newFragment = (name: string): Record<string, string> => {
  const slug = name
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[^a-z]+|-+$/g, "");
  const id = `org.example.${slug || "fragment"}`;
  return {
    ".project/manifest.json": json({ name, builders: ["org.statewalker.build-fragment"] }),
    "package.json": json({
      name: `@example/${slug || "fragment"}`,
      version: "0.1.0",
      private: true,
      type: "module",
      exports: { ".": "./src/index.ts", "./api": "./src/api.ts", "./server": "./src/server.ts" },
      devDependencies: { typescript: "^7.0.0", vitest: "^5.0.0" },
    }),
    "tsconfig.json": json({
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        lib: ["ES2023", "DOM", "DOM.Iterable"],
        strict: true,
        noEmit: true,
        allowImportingTsExtensions: true,
        skipLibCheck: true,
      },
      include: ["src", "tests"],
    }),
    ".gitignore": "node_modules\n.git-dist\n",
    "src/api.ts": `// What others know of the fragment: its id, its commands, its view. Every name begins with the id.
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "${id}";
const { adapter, change, command, viewObject } = declare(ID);

const Item = s.object({ id: s.integer(), text: s.string(), done: s.boolean() });
export type Item = Infer<typeof Item>;

/** People have it in the command palette, agents as a tool. */
export const AddItem = command("add", {
  title: "Add to the List",
  description: "Adds a line to the list.",
  categories: ["Development"],
  tags: ["lists.write"],
  expose: ["agent"],
  input: { text: s.string({ minLength: 1, maxLength: 200, description: "What to add" }) },
  output: Item,
});
export const ListItems = command("list", {
  title: "Read the List",
  description: "Reads the lines of the list.",
  categories: ["Development"],
  tags: ["lists.read"],
  access: "read",
  expose: ["agent"],
  input: {},
  output: s.object({ items: s.array(Item) }),
});
export const SetDone = command("set-done", {
  title: "Mark a Line as Done",
  categories: ["Development"],
  tags: ["lists.write"],
  input: { id: s.integer(), done: s.boolean() },
  output: s.object({}),
});
export const ShowList = command("show", {
  title: ${JSON.stringify(name)},
  // what it is about, and what the view is for: its place in the page, and its group in the View menu
  categories: ["Development"],
  tags: ["lists", "development"],
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string() }),
});

/** The server part, as the rest of the fragment calls it. */
export interface ItemsApi {
  all(): Promise<Item[]>;
  add(text: string): Promise<Item>;
  setDone(id: number, done: boolean): Promise<void>;
}
export const Items = adapter<ItemsApi>("items");
export const ItemsChanged = change<{ count: number }>("changed");
export const ListView = viewObject("list");
`,
    "src/items.ts": `import type { Item } from "./api.ts";

/** How much of the list is done, in words. */
export function progress(items: readonly Item[]): string {
  if (!items.length) return "Nothing on the list yet";
  return \`\${items.filter((item) => item.done).length} of \${items.length} done\`;
}
`,
    "src/server.ts": `// The server part: a Durable Object of the workspace, which keeps the list in SQLite.
import { changed, defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { type Item, type ItemsApi, ItemsChanged } from "./api.ts";

function rows({ storage }: ServerContext, query: string, ...values: (string | number)[]): Item[] {
  storage.sql.exec(
    "create table if not exists items (id integer primary key, text text not null, done integer not null default 0)",
  );
  return storage.sql
    .exec(query, ...values)
    .toArray()
    .map((row) => ({ id: Number(row.id), text: String(row.text), done: row.done === 1 }));
}
/** The views that show the list load it again. */
const tell = (ctx: ServerContext) =>
  ctx.emit(changed(ItemsChanged, { count: rows(ctx, "select * from items").length }));

const methods = {
  all: (ctx) => rows(ctx, "select * from items order by id"),
  add: (ctx, text: string) => {
    const [item] = rows(ctx, "insert into items (text) values (?) returning *", text);
    if (!item) throw new Error("The line was not kept");
    tell(ctx);
    return item;
  },
  setDone: (ctx, id: number, done: boolean) => {
    rows(ctx, "update items set done = ? where id = ?", done ? 1 : 0, id);
    tell(ctx);
  },
} satisfies ServerOf<ItemsApi>;

export const server = defineServer(methods);
`,
    "src/index.ts": `// The fragment: what its commands do, and its view.
import { adapter, command, defineFragment, forward, Views, viewType } from "@statewalker/core.sdk";
import { act, bind, column, field, list, row, text } from "@statewalker/core.sdk/a2ui";
import { AddItem, ID, Items, ItemsChanged, ListItems, ListView, SetDone, ShowList } from "./api.ts";
import { progress } from "./items.ts";

export default defineFragment({
  id: ID,
  title: ${JSON.stringify(name)},
  requires: [Views],
  contributes: [
    adapter(Items, forward("all", "add", "setDone")),
    command(AddItem, (ctx, { text }) => ctx.get(Items).add(text.trim())),
    command(ListItems, async (ctx) => ({ items: await ctx.get(Items).all() })),
    command(SetDone, async (ctx, { id, done }) => {
      await ctx.get(Items).setDone(id, done);
      return {};
    }),
    command(ShowList, async (ctx) => ({ surfaceId: await ctx.get(Views).open(ListView) }), {
      menu: { menu: "view", icon: "list-todo" },
    }),
    viewType({
      type: ListView.type,
      title: ${JSON.stringify(name)},
      icon: "list-todo",
      on: [ItemsChanged],
      fields: ["text"],
      data: ["items", "progress"],
      async load({ data, fields }, ctx) {
        const items = await ctx.get(Items).all();
        data.items = items.map((item) => ({
          ...item,
          line: \`\${item.done ? "✓" : "○"} \${item.text}\`,
          action: item.done ? "Not done" : "Done",
        }));
        data.progress = progress(items);
        fields.text ??= "";
      },
      components: () => [
        column("root", ["form", "progress", "items"]),
        row("form", ["text", "add"], { align: "end" }),
        field("text", "What to do", bind("/text")),
        ...act("add", "Add", "add", {}, "primary"),
        text("progress", bind("/progress"), "caption"),
        list("items", "item", "/items"),
        row("item", ["line", "toggle"], { align: "center" }),
        text("line", bind("line")),
        ...act("toggle", bind("action"), "toggle", { id: bind("id"), done: bind("done") }),
      ],
      actions: {
        async add({ object, ctx }) {
          const text = String(object.fields.text).trim();
          if (!text) return;
          await ctx.command(AddItem)({ text });
          object.fields.text = "";
        },
        async toggle({ input, ctx }) {
          await ctx.command(SetDone)({ id: Number(input.id), done: input.done !== true });
        },
      },
    }),
  ],
});
`,
    "tests/items.test.ts": `import { expect, test } from "vitest";
import { progress } from "../src/items.ts";

test("says how much is done", () => {
  expect(progress([])).toBe("Nothing on the list yet");
  expect(
    progress([
      { id: 1, text: "Bread", done: true },
      { id: 2, text: "Milk", done: false },
    ]),
  ).toBe("1 of 2 done");
});
`,
    "tests/app.test.ts": `// The fragment in a small application of its own, driven by its commands as a page or an agent does.
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { AddItem, ListItems, SetDone } from "../src/api.ts";

const own = await fragmentPackage(new URL("..", import.meta.url));

test("keeps the list, also after a restart", async () => {
  const app = await testApplication([l10n, workbench, own]);
  const { id } = await app.run(AddItem, { text: "Bread" });
  await app.run(SetDone, { id, done: true });
  await app.sleep();
  expect(await app.run(ListItems)).toEqual({ items: [{ id, text: "Bread", done: true }] });
  await app.host.close();
});
`,
    "README.md": `# ${name}

A fragment of the StateWalker platform: commands, a server part that keeps a list, and a view.

- \`src/api.ts\` declares what others may use of it, \`src/index.ts\` says what the commands do and draws the
  view, and \`src/server.ts\` keeps the data.
- Run, Run in This Workspace starts it here once you agree, and each later build replaces it: View,
  ${name} then opens its view.
- Run, Make a Stable Version makes one to install elsewhere, from committed sources.
`,
  };
};
