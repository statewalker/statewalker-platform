// A new web app (statewalker/statewalker-root#1179): pages in `client/`, a Worker with a Durable Object
// in `server/`, and a test. `npx wrangler` runs and deploys the same files elsewhere.

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** `name` as npm and wrangler take one. */
const slugOf = (name: string) =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 63)
    .replace(/^-+|-+$/g, "") || "web-app";

/** Its files, by their path. */
export const webApp = (name: string): Record<string, string> => ({
  ".project/manifest.json": json({
    name,
    // the pages alone: what is in `server/` is none
    builders: [{ id: "org.statewalker.build-modules", root: "client" }],
  }),
  "package.json": json({
    name: slugOf(name),
    private: true,
    type: "module",
    scripts: {
      build:
        "esbuild client/main.ts client/index.html client/style.css --bundle --format=esm --loader:.html=copy --outdir=build",
      dev: "npm run build && wrangler dev",
      deploy: "npm run build && wrangler deploy",
      test: "vitest run",
    },
    devDependencies: {
      "@cloudflare/workers-types": "^5.20261101.0",
      esbuild: "^0.28.0",
      typescript: "^7.0.0",
      vitest: "^5.0.0",
      wrangler: "^4.170.0",
    },
  }),
  "tsconfig.json": json({
    compilerOptions: {
      target: "ES2024",
      module: "ESNext",
      moduleResolution: "Bundler",
      lib: ["ES2024", "DOM", "DOM.Iterable"],
      types: ["@cloudflare/workers-types"],
      strict: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      skipLibCheck: true,
    },
    include: ["client", "server", "tests"],
  }),
  ".gitignore": "node_modules\nbuild\n.wrangler\n.dev.vars\n",
  "wrangler.json": json({
    name: slugOf(name),
    main: "server/worker.ts",
    compatibility_date: "2026-11-01",
    assets: { directory: "./build" },
    durable_objects: { bindings: [{ name: "GUEST_BOOK", class_name: "GuestBook" }] },
    migrations: [{ tag: "v1", new_sqlite_classes: ["GuestBook"] }],
  }),
  "client/index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Guest book</title>
    <link rel="stylesheet" href="./style.css" />
    <script type="module" src="./main.js"></script>
  </head>
  <body>
    <h1>Guest book</h1>
    <form>
      <input name="text" aria-label="Your message" placeholder="Your message" required />
      <button>Sign</button>
    </form>
    <p role="alert"></p>
    <ul></ul>
  </body>
</html>
`,
  "client/style.css": `body {
  font: 16px/1.5 system-ui, sans-serif;
  margin: 2rem auto;
  max-width: 36rem;
  padding: 0 1rem;
}
form {
  display: flex;
  gap: 0.5rem;
}
input {
  min-width: 0;
  flex: 1;
}
input,
button {
  font: inherit;
  padding: 0.4rem 0.8rem;
}
[role="alert"] {
  color: #b3261e;
}
`,
  "client/main.ts": `// The page: it asks the Worker (server/worker.ts) for the messages, and sends it new ones.
import type { Message } from "../server/guest-book.ts";

const form = document.querySelector("form") as HTMLFormElement;
const list = document.querySelector("ul") as HTMLUListElement;
const alert = document.querySelector("[role=alert]") as HTMLElement;

async function show(answer: Response) {
  alert.textContent = answer.ok ? "" : await answer.text();
  if (!answer.ok) return;
  const messages: Message[] = await answer.json();
  list.replaceChildren(
    ...messages.map(({ text }) => Object.assign(document.createElement("li"), { textContent: text })),
  );
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  await show(await fetch("/api/messages", { method: "POST", body: new FormData(form) }));
  form.reset();
});

await show(await fetch("/api/messages"));
`,
  "server/worker.ts": `// The Worker: it answers what the pages of client/ do not.
import type { GuestBook } from "./guest-book.ts";
import { clean } from "./text.ts";

export { GuestBook } from "./guest-book.ts";

interface Env {
  GUEST_BOOK: DurableObjectNamespace<GuestBook>;
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname !== "/api/messages") return new Response("Not found", { status: 404 });
    const book = env.GUEST_BOOK.getByName("main");
    if (request.method === "POST") {
      const text = clean(String((await request.formData()).get("text") ?? ""));
      if (!text) return new Response("Write something first", { status: 400 });
      await book.sign(text);
      console.log("signed", text);
    }
    return Response.json(await book.messages());
  },
} satisfies ExportedHandler<Env>;
`,
  "server/guest-book.ts": `// The messages, in the SQLite storage of a Durable Object.
import { DurableObject } from "cloudflare:workers";

export type Message = { text: string; at: number };

export class GuestBook extends DurableObject {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    ctx.storage.sql.exec(
      "create table if not exists messages (text text not null, at integer not null)",
    );
  }

  sign(text: string) {
    this.ctx.storage.sql.exec("insert into messages values (?, ?)", text, Date.now());
  }

  /** The last ones, the newest first. */
  messages(): Message[] {
    return this.ctx.storage.sql
      .exec<Message>("select text, at from messages order by at desc, rowid desc limit 50")
      .toArray();
  }
}
`,
  "server/text.ts": `/** A message as it is kept: on one line, of 200 characters at most. */
export const clean = (text: string) => text.replace(/\\s+/g, " ").trim().slice(0, 200);
`,
  "tests/text.test.ts": `import { expect, test } from "vitest";
import { clean } from "../server/text.ts";

test("a message is kept on one line, and not too long", () => {
  expect(clean("  Hello\\n there ")).toBe("Hello there");
  expect(clean("a".repeat(300))).toHaveLength(200);
});
`,
  "README.md": `# ${name}

A web app: the pages of \`client/\` ask the Worker of \`server/\`, which keeps its data in a Durable Object.

- In Code studio the preview shows it, and View, Worker its log.
- With Node: \`npm install\`, then \`npm run dev\` to run it, \`npm test\` to test it, and \`npm run deploy\` to put
  it on Cloudflare.
`,
});
