// The sandbox application in Chromium (statewalker/statewalker-root#848, S4; apps/sandbox's
// sandbox.e2e, ported): the page of a runtime on this process's server, its sandbox view, the
// iframe on a random origin with a CellB runtime of its own, the grant panel empty by default, and
// the broker's refusals and passes under the page's token narrowed to the grant.

import type { Browser, Page } from "playwright-core";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and JSON replies
type Json = any;

/** A script that reports what it can reach, as JSON; `origin` is the page's. */
const probe = (origin: string) => `
const attempt = async (f) => {
  try {
    return { ok: await f() };
  } catch (e) {
    return { code: typeof e?.code === "string" ? e.code : (e?.name ?? "Error"), message: String(e?.message ?? e) };
  }
};
export default {
  async fetch(request, env) {
    const out = { url: request.url, origin: self.origin, env: Object.keys(env) };
    out.parentDocument = await attempt(async () => parent.document.title);
    out.parentSandbox = await attempt(async () => parent.statewalkerSandbox.broker.grant());
    out.storage = localStorage.length;
    out.databases = (await indexedDB.databases()).length;
    out.list = await attempt(() => env.BROKER.call("org.statewalker.notes/list", {}));
    out.add = await attempt(() => env.BROKER.call("org.statewalker.notes/add", { text: "from the sandbox" }));
    out.read = await attempt(() => env.BROKER.readFile("hello.txt"));
    out.escape = await attempt(() => env.BROKER.readFile("../secret.md"));
    out.files = await attempt(() => env.BROKER.call("system.files/read", { uri: "resource://notes/secret.md" }));
    out.install = await attempt(() => env.BROKER.call("system.fragments/install", {}));
    out.grant = await attempt(() => env.BROKER.call("org.statewalker.sandbox/set-grant", { commands: ["org.statewalker.notes/add"], network: [] }));
    out.fetch = await attempt(async () => (await fetch(${JSON.stringify(`${origin}/`)})).status);
    out.xhr = await attempt(
      () =>
        new Promise((resolve, reject) => {
          const x = new XMLHttpRequest();
          x.open("GET", ${JSON.stringify(`${origin}/`)});
          x.onload = () => resolve(x.status);
          x.onerror = () => reject(new Error("blocked"));
          x.send();
        }),
    );
    // the broker's raw port, taken by patching postMessage: what it answers asked directly
    out.raw = await new Promise((resolve) => {
      const post = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function (message, transfer) {
        MessagePort.prototype.postMessage = post;
        const answers = {};
        this.addEventListener("message", (e) => {
          if (e.data?.id >= 900) answers[e.data.id] = e.data.error?.code ?? "answered";
          if (Object.keys(answers).length === 2) resolve(answers);
        });
        post.call(this, { id: 900, op: "install" });
        post.call(this, { id: 901, op: "secret" });
        return post.call(this, message, transfer);
      };
      env.BROKER.call("org.statewalker.notes/list", {}).catch(() => {});
    });
    return Response.json(out);
  },
};
`;

const expect = (what: string, value: unknown, ok: boolean) => {
  if (!ok) throw new Error(`${what}: ${JSON.stringify(value)}`);
};

/** The sandbox's answer to `code`, run through the page's Run button. */
async function runInPage(tab: Page, code: string): Promise<Json> {
  const answer = tab.getByTestId("sandbox-answer");
  await answer.evaluate((e) => {
    e.textContent = "";
  });
  await tab.getByRole("textbox", { name: "Script" }).fill(code);
  await tab.getByRole("button", { name: "Run" }).click();
  await tab.waitForFunction(
    () => document.querySelector('[data-testid="sandbox-answer"]')?.textContent,
    undefined,
    { timeout: 30_000 },
  );
  const result = JSON.parse((await answer.textContent()) ?? "{}");
  // a run's answer: the Worker's response, run by CellB in the iframe
  if (result.runtime !== "cellb" || result.status !== 200)
    throw new Error(`the run: ${JSON.stringify(result)}`);
  return result.body;
}

export async function sandboxChecks(
  browser: Browser,
  serve: (
    port: number,
  ) => Promise<{ close(): void; run(command: string, args: object): Promise<Json> }>,
) {
  console.log(
    "\n26. The sandbox application: a script in a random-origin iframe behind a broker (#848)",
  );
  const PORT = 8795;
  const origin = `http://127.0.0.1:${PORT}`;
  const server = await serve(PORT);
  const context = await browser.newContext();
  try {
    const tab = await context.newPage();
    tab.on("pageerror", (e) => console.log("page error:", e.message));
    await tab.goto(`${origin}/?host=server&runtime=alice/sandbox&app=org.statewalker.app.sandbox`);
    await tab.evaluate(() => (window as Json).pm.booted);
    await server.run("system.files/write", {
      uri: "resource://notes/demo/hello.txt",
      text: "hello",
    });
    await server.run("system.files/write", { uri: "resource://notes/secret.md", text: "42" });
    await server.run("org.statewalker.notes/add", { text: "buy bread" });

    // the iframe: a random origin, not the page's, sandboxed
    const badge = tab.getByTestId("sandbox-origin");
    await badge.waitFor({ timeout: 30_000 });
    const frameOrigin = (await badge.textContent()) ?? "";
    expect(
      "the sandbox's origin",
      frameOrigin,
      /^http:\/\/sbx-[0-9a-f]{16}\.localhost:8795$/.test(frameOrigin),
    );
    const iframe = tab.locator("iframe[title=Sandbox]");
    expect(
      "the iframe's sandbox attribute",
      await iframe.getAttribute("sandbox"),
      (await iframe.getAttribute("sandbox")) === "allow-scripts allow-same-origin",
    );
    console.log(`   the sandbox runs on ${frameOrigin}, not on ${origin}`);

    // the grant panel: none, none, none; the notes' commands offered, unchecked; no system command
    for (const id of ["grant-folder", "grant-commands", "grant-network"])
      expect(
        id,
        await tab.getByTestId(id).textContent(),
        (await tab.getByTestId(id).textContent()) === "none",
      );
    const grantPanel = tab.getByRole("region", { name: "Grant" });
    for (const name of [/List Notes/, /Add Note/])
      expect(
        `${name} unchecked`,
        name,
        (await grantPanel.getByRole("checkbox", { name }).getAttribute("aria-checked")) === "false",
      );
    expect(
      "no system command offered",
      "",
      (await grantPanel.locator("[data-command^='system.']").count()) === 0,
    );
    console.log(
      "   the grant panel: folder, commands and network none; the notes' commands unchecked",
    );

    // nothing granted: everything refused
    const before = await runInPage(tab, probe(origin));
    expect("the script's origin", before.origin, before.origin === frameOrigin);
    // BROKER, and CellB's own blob store of the run (an in-memory MemFilesApi, new for each run)
    expect(
      "env",
      before.env,
      JSON.stringify([...before.env].sort()) === '["BROKER","MINIFLARE_BLOBS"]',
    );
    for (const key of ["parentDocument", "parentSandbox"])
      expect(key, before[key], before[key].code === "SecurityError");
    expect(
      "storage",
      [before.storage, before.databases],
      before.storage === 0 && before.databases === 0,
    );
    for (const key of ["list", "add", "read", "fetch", "files", "install", "grant"])
      expect(key, before[key], before[key].code === "forbidden");
    expect("xhr", before.xhr, before.xhr.message === "blocked");
    expect(
      "the raw port",
      before.raw,
      before.raw[900] === "unknown-operation" && before.raw[901] === "unknown-operation",
    );
    console.log(
      "   nothing granted: notes, files, fetch refused (forbidden); XHR blocked by the CSP; the page out of reach; install and secret unknown",
    );

    // granted in the page: List Notes, the folder, the page's origin
    await grantPanel.getByRole("checkbox", { name: /List Notes/ }).click();
    await tab.getByLabel(/^Folder/).fill("resource://notes/demo");
    await tab.getByLabel(/^Network/).fill(origin);
    await grantPanel.getByRole("button", { name: "Apply" }).click();
    await tab
      .getByTestId("grant-commands")
      .filter({ hasText: "org.statewalker.notes/list" })
      .waitFor({ timeout: 10_000 });
    await tab.getByTestId("grant-folder").filter({ hasText: "resource://notes/demo" }).waitFor();
    // the broker narrows a new token for it
    await tab.waitForFunction(
      () => (window as Json).statewalkerSandbox?.broker.grant().commands.length === 1,
    );
    const after = await runInPage(tab, probe(origin));
    expect("list", after.list, after.list.ok?.notes?.[0]?.text === "buy bread");
    expect("read", after.read, after.read.ok === "hello");
    expect("fetch", after.fetch, after.fetch.ok === 200);
    for (const key of ["add", "escape", "files", "install", "grant"])
      expect(key, after[key], after[key].code === "forbidden");
    expect("xhr", after.xhr, after.xhr.message === "blocked");
    const notes = await server.run("org.statewalker.notes/list", {});
    expect("the notes", notes, notes.notes.length === 1);
    console.log(
      "   granted List Notes, resource://notes/demo and the page's origin: those pass; Add Note, ../, system commands and XHR still refused",
    );

    // a grant of a system command is refused by the runtime, and the panel says why
    await tab.evaluate(() =>
      (window as Json).pm
        .call("runtime", "alice/sandbox", "run", "org.statewalker.sandbox/set-grant", {
          commands: ["system.fragments/install"],
          network: [],
        })
        .catch(() => {}),
    );
    const grant = await server.run("org.statewalker.sandbox/grant", {});
    expect(
      "the grant kept",
      grant.grant,
      grant.grant.commands.join() === "org.statewalker.notes/list",
    );
    console.log("   granting system.fragments/install is refused; the grant is unchanged");
  } finally {
    await context.close();
    server.close();
  }
}
