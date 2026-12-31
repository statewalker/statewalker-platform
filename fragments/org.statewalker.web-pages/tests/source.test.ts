// The network on Node: a name's number is looked at before the connection is made to it; and a page
// read through it, its redirects one by one.

import { createServer } from "node:http";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { PageAnswer, PageSourceApi } from "../src/api.js";
import { LIMITS, readPage } from "../src/read.js";
import { networkSource, nodeSource } from "../src/source.js";

let asked = 0;
const server = createServer((req, res) => {
  asked++;
  if (req.url === "/zip") {
    res.writeHead(200, { "content-type": "text/plain", "content-encoding": "gzip" });
    res.end(gzipSync("packed"));
  } else res.writeHead(302, { location: "/zip" }).end();
});
let port = 0;
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  port = (server.address() as { port: number }).port;
});
afterAll(() => server.close());

const signal = AbortSignal.timeout(20_000);
const modules = {
  https: await import("node:https"),
  http: (await import("node:http")) as unknown as typeof import("node:https"),
  dns: await import("node:dns"),
  stream: await import("node:stream"),
};

test("on Node, neither a number nor a name that leads inside is connected to", async () => {
  for (const host of ["127.0.0.1", "localhost", "[::1]"])
    await expect(networkSource().read(`http://${host}:${port}/zip`, signal), host).rejects.toThrow(
      expect.objectContaining({ name: "NotPublic" }),
    );
  expect(asked).toBe(0);
  const open = nodeSource(modules, () => true);
  const zip = await open.read(`http://localhost:${port}/zip`, signal);
  expect(await new Response(zip.body).text()).toBe("packed");
  expect(await open.read(`http://127.0.0.1:${port}/`, signal)).toMatchObject({
    status: 302,
    location: "/zip",
  });
});

const site = (pages: Record<string, Partial<PageAnswer> & { text?: string }>) => {
  const read: string[] = [];
  const source: PageSourceApi = {
    read: async (address) => {
      read.push(address);
      const page = pages[address];
      if (!page) throw new TypeError("fetch failed");
      return {
        status: 200,
        type: "text/html",
        body: new Response(page.text ?? "").body,
        ...page,
      };
    },
  };
  return { source, read };
};
const codeOf = (source: PageSourceApi, address: string) =>
  readPage(source, address).then(
    () => undefined,
    (e) => e.code ?? e,
  );

test("redirects are followed one by one, never inside", async () => {
  const { source, read } = site({
    "https://a.example/": { status: 301, location: "/b" },
    "https://a.example/b": { status: 302, location: "http://127.0.0.1/admin" },
    "https://a.example/loop": { status: 302, location: "/loop" },
    "https://a.example/ftp": { status: 302, location: "ftp://a.example/" },
  });
  expect(await codeOf(source, "a.example")).toBe("not-public");
  expect(read).toEqual(["https://a.example/", "https://a.example/b"]);
  expect(await codeOf(source, "a.example/loop")).toBe("unreachable");
  expect(await codeOf(source, "a.example/ftp")).toBe("unreachable");
});

test("what is no page to keep is said to be so", async () => {
  const long = new ReadableStream<Uint8Array>({
    pull: (c) => c.enqueue(new Uint8Array(1024 * 1024)),
  });
  const shell = `<html><head><title>App</title></head><body><noscript>${"Turn scripts on. ".repeat(30)}</noscript><div id="root">Loading</div><script src="/app.js"></script></body></html>`;
  const { source } = site({
    "https://a.example/gone": { status: 404 },
    "https://a.example/pdf": { type: "application/pdf" },
    "https://a.example/long": { body: long },
    "https://a.example/app": { text: shell },
    "https://a.example/empty": { type: "text/plain", text: " " },
    "https://a.example/deep": { text: "<div>".repeat(5000) },
  });
  expect(LIMITS.size).toBeLessThan(10 * 1024 * 1024);
  const codes = Object.fromEntries(
    await Promise.all(
      ["gone", "pdf", "long", "app", "empty", "deep", "away"].map(async (name) => [
        name,
        await codeOf(source, `https://a.example/${name}`),
      ]),
    ),
  );
  expect(codes).toEqual({
    gone: "refused",
    pdf: "not-a-page",
    long: "too-large",
    app: "needs-a-browser",
    empty: "no-text",
    deep: "too-large",
    away: "unreachable",
  });
});

const ARTICLE = `<!doctype html><html lang="en"><head><title>Tides | The Shore</title><meta charset="windows-1252">
<meta property="og:site_name" content="The Shore"><meta name="author" content="Ann Lee"></head><body>
<nav><a href="/">Home</a> <a href="/all">All</a></nav><aside>Subscribe now</aside>
<article><h1>Tides</h1>${Array.from({ length: 6 }, (_, i) => `<p>Paragraph ${i} says that the sea rises, and falls, twice a day, as the moon pulls it along the caf\u00e9 of the shore.</p>`).join("")}
<h2>Why</h2><p>See <a href="../moon">the moon</a>, whose pull, by far the strongest, makes the water rise, twice, every day.</p></article>
<footer>All rights reserved</footer><script>track()</script></body></html>`;

test("a page's main text, with whole links, in its own charset; its title once", async () => {
  const bytes = Uint8Array.from(ARTICLE, (c) => c.charCodeAt(0));
  const { source } = site({ "https://a.example/b/tides": { body: new Response(bytes).body } });
  const page = await readPage(source, "https://a.example/b/tides#why");
  expect(page).toMatchObject({
    address: "https://a.example/b/tides",
    author: "Ann Lee",
    site: "The Shore",
  });
  expect(page.title).toMatch(/^Tides/);
  expect(page.markdown).toContain("café of the shore.");
  expect(page.markdown).toContain("## Why\n\nSee [the moon](https://a.example/moon), whose");
  expect(page.markdown).not.toMatch(/Subscribe|Home|rights|track|# Tides/);
});

test("a short page with a script is still a page", async () => {
  const { source } = site({
    "https://a.example/": {
      text: "<h1>Example</h1><p>This name is for use in examples, and needs no permission of anyone.</p><script>1</script>",
    },
  });
  expect(await readPage(source, "a.example")).toMatchObject({ title: "Example" });
});

test("Markdown and plain text are kept as they are", async () => {
  const { source } = site({
    "https://a.example/read%20me.md": {
      type: "text/markdown; charset=utf-8",
      text: "# Hello\n\n*hi*\n",
    },
    "https://a.example/a%20b.txt": { type: "text/plain", text: "only text" },
  });
  expect(await readPage(source, "https://a.example/read%20me.md")).toMatchObject({
    title: "Hello",
    markdown: "*hi*",
  });
  expect((await readPage(source, "https://a.example/a%20b.txt")).title).toBe("a b.txt");
});
