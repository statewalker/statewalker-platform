// The files commands exposed to agents (statewalker/statewalker-root#630), in Chromium: the files
// fragment's catalogue (`.well-known/openapi.json`) carries the exposures (`list`, `stat`, `read`
// as agent reads; `write` and the commands that create, copy, move, rename and delete as agent
// writes; no `http`, the fragment has no server half), an agent session (system.agents, its fake
// model) gets exactly those as tools, and under the user's default policy (Ask) each call waits for
// the user: a list and a read run once allowed, a denied write changes nothing.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Launched, launch } from "@statewalker/app-shell.node/launch";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const FILES = "org.statewalker.fragment-files";

const READS = ["list", "read", "stat"];
const WRITES = [
  "copy-to",
  "delete",
  "duplicate",
  "move",
  "move-to",
  "new-file",
  "new-folder",
  "rename",
  "write",
];

let browser: Browser;
let app: Launched;
beforeAll(async () => {
  if (!existsSync(join(DIST, "index.html"))) {
    throw new Error(`no build at ${DIST}: run \`pnpm run build\` in apps/files first`);
  }
  browser = await chromium.launch();
  app = await launch("browser");
});
afterAll(async () => {
  await browser?.close();
  await app?.close();
});

async function open(): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 860 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${app.url}?storage=memory`);
  await page.waitForFunction(() => window.platform !== undefined);
  await page.locator('[role="treeitem"][data-uri="file:///browser/welcome.md"]').waitFor();
  return { page, errors };
}

/** Start an agent session (once) and send it `text`, not awaiting the turn. */
const send = (page: Page, text: string) =>
  page.evaluate((text) => {
    const agents = window.platform.agents;
    if (!agents) throw new Error("no agents");
    const session = agents.sessions()[0] ?? agents.start();
    void session.send(text);
  }, text);

/** The session's last assistant text, once its turn has ended. */
async function reply(page: Page): Promise<string> {
  await page.waitForFunction(() => {
    const session = window.platform.agents?.sessions()[0];
    return session !== undefined && !session.busy() && session.events().length > 0;
  });
  return page.evaluate(() => {
    const events = window.platform.agents?.sessions()[0]?.events() ?? [];
    const last = [...events].reverse().find((e) => e.type === "assistant") as
      | { text: string }
      | undefined;
    return last?.text ?? "";
  });
}

/** Answer the approval dialog for `tool`, after checking it shows `shows`. */
async function approve(page: Page, tool: string, answer: "Allow" | "Deny", shows: string) {
  const dialog = page.getByRole("dialog", { name: `Allow ${FILES}/${tool}?` });
  await dialog.waitFor();
  await expect(dialog.innerText()).resolves.toContain(shows);
  await dialog.getByRole("button", { name: answer }).click();
  await dialog.waitFor({ state: "detached" });
}

const fileText = (page: Page, uri: string) =>
  page.evaluate(
    async ({ uri, id }) =>
      (await window.platform.commands.call<{ text: string }>(`${id}/read`, { uri })).text,
    { uri, id: FILES },
  );

describe("the files commands exposed to agents", () => {
  it("lists the exposures in the fragment's openapi.json; the other commands carry none", async () => {
    const { page } = await open();
    const catalogue = await page.evaluate(async (id) => {
      const response = await fetch(`fragments/${id}/.well-known/openapi.json`);
      return { status: response.status, json: (await response.json()) as unknown };
    }, FILES);
    expect(catalogue.status).toBe(200);
    const paths = (
      catalogue.json as {
        paths: Record<string, { post: { operationId: string; "x-exposures"?: unknown } }>;
      }
    ).paths;
    const exposures = Object.fromEntries(
      Object.values(paths).map(({ post }) => [post.operationId, post["x-exposures"]]),
    );
    for (const id of READS) expect(exposures[id], id).toEqual({ agent: { action: "read" } });
    for (const id of WRITES) expect(exposures[id], id).toEqual({ agent: { action: "write" } });
    const exposed = Object.entries(exposures)
      .filter(([, value]) => value !== undefined)
      .map(([id]) => id)
      .sort();
    expect(exposed).toEqual([...READS, ...WRITES].sort());
    // The UI's own commands stay internal: on the bus, in the catalogue, but no exposure.
    for (const id of ["open", "copy", "cut", "paste", "refresh", "copy-path", "choose-language"])
      expect(exposures[id], id).toBeUndefined();
    // No server half serves them: none is offered over HTTP or MCP.
    expect(JSON.stringify(Object.values(exposures))).not.toMatch(/"http"|"mcp"/);
    await page.context().close();
  });

  it("offers an agent session exactly the exposed commands as tools", async () => {
    const { page, errors } = await open();
    const tools = await page.evaluate(() => {
      const agents = window.platform.agents;
      const session = agents?.sessions()[0] ?? agents?.start();
      return session?.tools().map((t) => t.id) ?? [];
    });
    expect(tools.filter((id) => id.startsWith(`${FILES}/`)).sort()).toEqual(
      [...READS, ...WRITES].map((id) => `${FILES}/${id}`).sort(),
    );
    await send(page, `call ${FILES}/refresh`);
    await expect(reply(page)).resolves.toMatch(/refresh failed: .*is not a tool of this session/);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  it("under Ask, a list and a read run once allowed; a denied write changes nothing", async () => {
    const { page, errors } = await open();
    const before = await fileText(page, "file:///browser/welcome.md");

    await send(page, `call ${FILES}/list {"uri":"file:///browser"}`);
    await approve(page, "list", "Allow", "file:///browser");
    const listed = await reply(page);
    expect(listed).toMatch(new RegExp(`^${FILES}/list: `));
    expect(listed).toContain('"uri":"file:///browser/welcome.md"');

    await send(page, `call ${FILES}/read {"uri":"file:///browser/welcome.md"}`);
    await approve(page, "read", "Allow", "welcome.md");
    const read = await reply(page);
    expect(read).toMatch(new RegExp(`^${FILES}/read: `));
    expect(JSON.parse(read.slice(`${FILES}/read: `.length)).text).toBe(before);

    // A read asking for a stream fails, allowed or not: streams pass only on the bus (the agent
    // sees the bus's handler error, its cause kept from it).
    await send(page, `call ${FILES}/read {"uri":"file:///browser/welcome.md","encoding":"stream"}`);
    await approve(page, "read", "Allow", "stream");
    await expect(reply(page)).resolves.toBe(`${FILES}/read failed: handler-error: ${FILES}/read`);

    // The write asks; denied, the file stays as it was.
    await send(page, `call ${FILES}/write {"uri":"file:///browser/welcome.md","text":"gone"}`);
    await approve(page, "write", "Deny", '"text":"gone"');
    await expect(reply(page)).resolves.toMatch(new RegExp(`^${FILES}/write failed: `));
    await expect(fileText(page, "file:///browser/welcome.md")).resolves.toBe(before);

    // Without a `uri` an agent's delete acts on nothing: the selection (here welcome.md, the open
    // file's) is never its target, even once the call is allowed.
    await page.locator('[role="treeitem"][data-uri="file:///browser/welcome.md"]').click();
    await send(page, `call ${FILES}/delete {"confirm":false}`);
    await approve(page, "delete", "Allow", '"confirm":false');
    await expect(reply(page)).resolves.toBe(
      `${FILES}/delete failed: handler-error: ${FILES}/delete`,
    );
    await expect(fileText(page, "file:///browser/welcome.md")).resolves.toBe(before);

    // Allowed, it writes.
    await send(
      page,
      `call ${FILES}/write {"uri":"file:///temp/agent.txt","text":"from the agent"}`,
    );
    await approve(page, "write", "Allow", "agent.txt");
    await expect(reply(page)).resolves.toMatch(new RegExp(`^${FILES}/write: `));
    await expect(fileText(page, "file:///temp/agent.txt")).resolves.toBe("from the agent");
    expect(errors).toEqual([]);
    await page.context().close();
  });
});
