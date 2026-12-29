// @vitest-environment node
// The views of a fragment installed at run time (statewalker/statewalker-platform#724): the page was
// built without the fragment, reads its client half from the runtime, links it to its own React
// and component library, and draws its view, on workerd and with CellB in the page's tab. The
// address holds the code's hash: an upgrade changes it, and one the runtime has not installed is
// refused.

import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { BuiltArchive } from "@statewalker/core.host";
import type { AttachSnapshot } from "@statewalker/core.sdk";
import {
  appBuilder,
  buildFragmentArchive,
  RELEASE_SPECIFIERS,
  readArchive,
} from "@statewalker/devkit.app.node";
import {
  type HostApp,
  type HostRun,
  launchChromium,
  runOnHost,
  servePage,
} from "@statewalker/devkit.app.node/hosts";
import type { Page } from "playwright-core";
import { afterAll, expect, test } from "vitest";
import { catalog, pageApp } from "./app/catalog.js";

const root = new URL("./app/", import.meta.url).pathname;
const app: HostApp = {
  root,
  name: "page-app",
  catalog,
  ...appBuilder({
    root,
    catalog,
    fragmentFolder: (id) => new URL(`../../../../fragments/${id}/src`, import.meta.url).pathname,
    runtimeRelease: { catalog: join(root, "catalog.ts") },
    vendor: [{ from: "@sqlite.org/sqlite-wasm", files: /^sqlite3\.wasm$/, to: "." }],
    installedClients: true,
  }),
};
const RT = "alice/page";
const ID = "org.example.shown";

// copies live beside the fixtures, so their bare imports resolve in the workspace
const tmp = mkdtempSync(join(root, ".fragments-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

async function built(version: string, text: string): Promise<BuiltArchive> {
  const dir = join(tmp, version);
  cpSync(join(root, "fragments", "shown"), dir, { recursive: true });
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ ...pkg, version }));
  const client = join(dir, "client", "client.tsx");
  writeFileSync(client, readFileSync(client, "utf8").replace("shown v1", text));
  const { dir: out } = await buildFragmentArchive(dir, { shared: RELEASE_SPECIFIERS });
  return readArchive(out);
}

/** The hash a host names the archive's file of `role` by. */
const hashOf = ({ manifest }: BuiltArchive, role: "client" | "styles") =>
  manifest.files.find((f) => f.role === role)?.sha256.slice(0, 16) as string;

/** The application's page on `run`'s host: opened, or opened again. */
async function pageOn(run: HostRun): Promise<{
  page: Page;
  open(): Promise<void>;
  close(): Promise<void>;
}> {
  if (run.page) {
    const { page, open } = run.page;
    return { page, open: () => open(`runtime=${RT}`), close: async () => {} };
  }
  await app.buildWeb();
  // the host answers under its own address (kit.ts `Fetcher`), not the page's
  const fetch = async (request: Request) => {
    const { pathname, search } = new URL(request.url);
    return (run.edge as NonNullable<HostRun["edge"]>).fetch(
      new Request(`http://local${pathname}${search}`, request),
    );
  };
  const server = await servePage(app, 0, fetch, async (name, kind) => ({
    port: await run.connect(name, kind),
    close: () => {},
  }));
  const browser = await launchChromium();
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("page error:", e.message));
  return {
    page,
    open: async () => {
      await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/?runtime=${RT}`);
      await page.evaluate(() => (window as unknown as { pm: { booted: unknown } }).pm.booted);
    },
    close: async () => {
      await browser.close();
      server.close();
    },
  };
}

for (const host of ["workerd", "browser"] as const)
  test(`on ${host}: an installed fragment's view draws in a page built without it`, async () => {
    const v1 = await built("1.0.0", "shown v1");
    const v2 = await built("1.1.0", "shown v2");
    await runOnHost(app, host, async (run) => {
      const api = (method: string, ...args: unknown[]) => run.api("runtime", RT, method, ...args);
      const halfOf = async () =>
        ((await api("attach")) as AttachSnapshot).clients.find((c) => c.id === ID);
      await api("create", { id: RT, owner: "alice", application: pageApp.id });
      await api("uploadArchive", v1);
      await api("install", ID);

      const first = await halfOf();
      const hash = hashOf(v1, "client");
      const styles = hashOf(v1, "styles");
      expect(first).toEqual({
        id: ID,
        module: `archives/${ID}/${hash}.js`,
        hash,
        styles,
        components: ["ShownPanel"],
      });
      const { page, open, close } = await pageOn(run);
      try {
        expect(existsSync(`${root}web/build/fragments/${ID}.js`)).toBe(false);
        await open();
        await api("run", `${ID}/show`, {});
        await page.getByText("shown v1, from the runtime half").waitFor({ timeout: 5000 });
        // its state is the page's React's
        await page.getByRole("button", { name: "Clicked 0" }).click();
        await page.getByRole("button", { name: "Clicked 1" }).waitFor();

        // its own styles, which the page's stylesheet lacks: in its views, a popover of theirs
        // that is drawn at the page's end included, and nowhere else
        const styleOf = (selector: string, name: string) =>
          page.locator(selector).evaluate((e, n) => getComputedStyle(e).getPropertyValue(n), name);
        expect(await styleOf('[data-testid="box"]', "padding-top")).toBe("13px");
        await page.getByRole("button", { name: "Open" }).click();
        await page.getByText("Elsewhere in the page").waitFor();
        const inPopover = page.getByText("Elsewhere in the page");
        expect(await inPopover.evaluate((e) => getComputedStyle(e).paddingInlineStart)).toBe(
          "17px",
        );
        await page.keyboard.press("Escape");
        await page.evaluate(() => {
          const other = document.createElement("p");
          other.id = "outside";
          other.className = "p-[13px]";
          document.body.append(other);
        });
        expect(await styleOf("#outside", "padding-top")).toBe("0px");
        // the page's colours, not colours of its own
        const muted = await page.evaluate(() => {
          const probe = document.createElement("i");
          probe.style.color = "var(--muted-foreground)";
          document.body.append(probe);
          return getComputedStyle(probe).color;
        });
        expect(await styleOf('[data-testid="box"]', "color")).toBe(muted);

        // only what the runtime has installed is given
        await api("uploadArchive", v2);
        const next = hashOf(v2, "client");
        await expect(api("clientHalf", ID, next)).rejects.toThrow(/No client half/);
        await expect(api("clientHalf", "org.example.none", hash)).rejects.toThrow(/No client half/);

        await api("upgradeFragment", ID);
        expect(await halfOf()).toMatchObject({ module: `archives/${ID}/${next}.js`, hash: next });
        await expect(api("clientHalf", ID, hash)).rejects.toThrow(/No client half/);
        expect(await api("clientHalf", ID, hashOf(v2, "styles"))).toContain("@scope");
        await open();
        await page.getByText("shown v2, from the runtime half").waitFor();
      } finally {
        await close();
      }
    });
  }, 300_000);
