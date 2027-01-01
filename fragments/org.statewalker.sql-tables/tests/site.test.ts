// What a built site has of SQL (statewalker/statewalker-root#1230): queries asked as it is built, and
// its own files of the engine in a page, which asks no other server.

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { testApplication, testHost } from "@statewalker/core.host.node/testing";
import { command, defineFragment } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { chromium } from "playwright-core";
import { expect, test } from "vitest";
import { SITE_CODE, type SiteFile, SqlSites, type SqlSitesApi } from "../src/api.js";
import type { clientOf, database, saved } from "../src/site/sql.js";
import { CITIES, files, sql, withEngine } from "./app.js";

const inNode = test.skipIf(testHost !== "node");
const SITE = new URL("../src/generated-site/", import.meta.url);

/** Does `ask` in a runtime, as a builder of its reaches the adapter. */
async function inRuntime<T>(ask: (sites: SqlSitesApi) => T | Promise<T>): Promise<T> {
  const Ask = declare("tests.asks").command("ask", {
    title: "Ask",
    input: s.strict({}),
    output: s.strict({}),
    access: "read",
  });
  let told: { value: T } | { failed: unknown } | undefined;
  const asks = defineFragment({
    id: "tests.asks",
    title: "Asks",
    contributes: [
      command(Ask, async ({ workspace }) => {
        try {
          told = { value: await ask(workspace.requireFor(SqlSites, undefined)) };
        } catch (failed) {
          told = { failed };
        }
        return {};
      }),
    ],
  });
  const app = await testApplication([l10n, workbench, files, sql, asks], { owner: "alice" });
  await app.run(Ask, {});
  if (!told) throw new Error("not asked");
  if ("failed" in told) throw told.failed;
  return told.value;
}
const file = (name: string, text: string, more: Partial<SiteFile> = {}): SiteFile => {
  const bytes = new TextEncoder().encode(text);
  return {
    uri: `resource://notes/${name}`,
    name,
    size: bytes.length,
    date: 1,
    read: async function* () {
      yield bytes;
    },
    ...more,
  };
};

inNode(
  "a query of a build is asked of the files it gives; what is wrong is said in words",
  async () => {
    withEngine();
    await inRuntime(async (sites) => {
      const cities = file("cities.csv", CITIES);
      const answer = await sites.answer([cities], "select city from cities where amount > 15;\n");
      expect(answer.rows).toEqual([["Oslo"]]);
      const named = file("cities.csv", CITIES, { tables: [{ name: "towns" }] });
      expect((await sites.answer([named], "select count(*) from towns")).rows).toEqual([[4]]);
      await expect(sites.answer([cities], "select * from nowhere")).rejects.toThrow(/nowhere/);
      await expect(sites.answer([], "select * from range(200000)")).rejects.toThrow(
        /too large to be saved/,
      );

      expect(["a.csv", "b.database.json", "c.md"].map(sites.kind)).toEqual([
        "table",
        "database",
        undefined,
      ]);
      // a file that is gone is no empty table
      const gone: SiteFile = { uri: named.uri, name: "towns.csv", size: 0, date: 0 };
      for (const tables of [[{ name: "towns" }], undefined])
        await expect(
          sites.answer([{ ...gone, ...(tables && { tables }) }], "select count(*) from towns"),
        ).rejects.toThrow();

      // an application that ships no files for sites
      expect(await sites.file(SITE_CODE)).toBeUndefined();
    });
  },
);

/** What the site's module gives a page. */
type Module = { database: typeof database; saved: typeof saved; clientOf: typeof clientOf };

inNode("a page asks with the site's own files, and no other server", async () => {
  const site: Record<string, string | Uint8Array> = {
    "/": "<!doctype html><title>site</title>",
    "/data/cities.csv": CITIES,
    "/answer.json": JSON.stringify({
      columns: [
        { name: "day", type: "date" },
        { name: "n", type: "number" },
      ],
      rows: [["2026-05-01", "7"]],
    }),
  };
  const server = createServer(async ({ url = "" }, answer) => {
    const type = /\.js$/.test(url) ? "text/javascript" : /\/$/.test(url) ? "text/html" : "";
    const found =
      site[url] ??
      (url.startsWith("/_sql/") &&
        (await readFile(new URL(url.slice(6), SITE)).catch(() => undefined)));
    answer.writeHead(found ? 200 : 404, { "content-type": type || "application/octet-stream" });
    answer.end(found || "");
  });
  await new Promise<void>((listens) => server.listen(0, "127.0.0.1", listens));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // `$CHROME`, else Chrome, else Playwright's own
  const browser = process.env.CHROME
    ? await chromium.launch({ executablePath: process.env.CHROME })
    : await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
  try {
    const page = await browser.newPage();
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    // answered with nothing, were it asked
    await page.route(
      (url) => url.protocol !== "blob:" && url.origin !== at,
      (route) => route.abort(),
    );
    await page.goto(`${at}/`);
    await page.addScriptTag({
      type: "module",
      content: 'import * as site from "/_sql/sql.js"; globalThis.site = site;',
    });
    await page.waitForFunction(() => "site" in globalThis);

    // a saved answer needs no engine
    const kept = await page.evaluate(async () => {
      const { saved } = (globalThis as unknown as { site: Module }).site;
      const rows = await saved("./answer.json", location.href).sql();
      return { day: rows[0]?.day instanceof Date, n: rows[0]?.n, columns: rows.columns };
    });
    expect(kept).toEqual({ day: true, n: 7, columns: ["day", "n"] });
    expect(requests.map((url) => url.slice(at.length))).toEqual([
      "/",
      "/_sql/sql.js",
      "/answer.json",
    ]);

    const live = await page.evaluate(async () => {
      const { database, clientOf } = (globalThis as unknown as { site: Module }).site;
      // notebook-kit's `sql`, as much as is used of it
      const sql = (strings: readonly string[], ...params: unknown[]) => ({
        flat: () => ({ strings: [...strings], params }),
      });
      const db = database(
        [
          { name: "cities.csv", at: "./data/cities.csv" },
          { name: "gone.csv", at: "./gone.csv" },
        ],
        location.href,
        sql,
      );
      const least = 15;
      const failed = (e: Error) => e.message;
      const made = await clientOf(sql).of({ t: [{ a: 1 }, { a: 2 }] });
      return {
        bound: [...(await db.sql`select city, amount from cities where amount > ${least}`)],
        // what a reader types is a value, never SQL
        text: (await db.sql`select ${"' or 1=1 --"} as said`)[0],
        named: await db.queryRow("select count(*) as n from cities where country = $c", {
          c: "Norway",
        }),
        placed: await db.queryRow("select ? + ? as n", [1, 2]),
        wrong: await db.query("select * from nowhere").catch(failed),
        write: await db.query("create table x (a int)").catch(failed),
        outside: await db.query("from read_csv('https://example.com/a.csv')").catch(failed),
        tables: await db.describeTables(),
        given: await made.queryRow("select sum(a) as n from t"),
      };
    });
    expect(live).toEqual({
      bound: [{ city: "Oslo", amount: 20 }],
      text: { said: "' or 1=1 --" },
      named: { n: 3 },
      placed: { n: 3 },
      wrong: expect.stringContaining("nowhere"),
      write: expect.any(String),
      outside: expect.any(String),
      tables: [{ name: "cities" }],
      given: { n: 3 },
    });
    expect(requests.filter((url) => !/^(blob:|data:)/.test(url) && !url.startsWith(at))).toEqual(
      [],
    );
  } finally {
    await browser.close();
    server.close();
  }
});
