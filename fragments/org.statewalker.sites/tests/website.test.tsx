// @vitest-environment jsdom
// The website a site is read as (jsdom): what its address answers, and the frame around it.

import type { DocumentOutline, EditorTool } from "@statewalker/core.sdk/client";
import type { Session } from "@statewalker/fragment.peershare/session";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { type Opener, SiteReader, setOpener, setPage } from "../client/reader.js";
import { bodyOf, serveSite, type Website } from "../client/website.js";
import { TEXTS } from "../src/texts.js";

afterEach(() => {
  document.body.innerHTML = "";
});

const ROOT = "resource://notes/about";
const PAGE = `---
owner: alice
---
# The budget

It is 1200 euros [1](../src/contract.md "The budget agreed is 1200 euros."), says <script>alert(1)</script>.
See [Planning](planning.md), [the plan](../src/plan.md), [away](https://example.org) or [x](javascript:alert(1)).
![Roof](../src/roof.png)

1. a person's own list

\`\`\`js
FileAttachment("data/costs.csv").csv({ typed: true })
\`\`\`
*Data: [src/costs.csv](../src/costs.csv)*

## Sources

1. [src/contract.md, line 3](../src/contract.md): “The budget agreed is 1200 euros.”
`;
const site: Website = {
  name: "About <the> works",
  labels: TEXTS,
  lang: "fr",
  pages: [
    { title: "Budget", file: "budget.md", uri: `${ROOT}/budget.md` },
    { title: "Été & plan", file: "été plan.md", uri: `${ROOT}/%C3%A9t%C3%A9%20plan.md` },
    { title: "Planning", file: "planning.md", uri: `${ROOT}/planning.md` },
  ],
};
const files: Record<string, string> = {
  [`${ROOT}/budget.md`]: PAGE,
  [`${ROOT}/%C3%A9t%C3%A9%20plan.md`]: "# Summer",
  "resource://notes/src/roof.png": "bytes",
  "resource://notes/src/page.html": "<script>1</script>",
};
const reach = () => ({
  open: vi.fn(),
  read: vi.fn(async (uri: string) => {
    if (!(uri in files)) throw new Error("404");
    return new TextEncoder().encode(files[uri]);
  }),
});
const ask = async (path: string, to = reach(), method = "GET") => {
  const r = await serveSite(
    site,
    to,
    new Request(new URL(path, "http://ps-x.localhost"), { method }),
  );
  return { status: r.status, headers: r.headers, text: await r.text(), to };
};

test("a page: citations go to their words, files open in the application, nothing runs", () => {
  const doc = new DOMParser().parseFromString(
    bodyOf(site, site.pages[0] as never, PAGE),
    "text/html",
  );
  const link = (text: string) =>
    [...doc.querySelectorAll("a")].find((a) => a.textContent === text) as HTMLAnchorElement;
  expect(link("1").getAttribute("href")).toBe("#source-1");
  expect(link("1").title).toBe("The budget agreed is 1200 euros.");
  expect(doc.getElementById("source-1")?.textContent).toContain("line 3");
  expect(doc.querySelectorAll("[id^=source-]")).toHaveLength(1);
  const opens = (uri: string) => `/_open?uri=${encodeURIComponent(uri)}`;
  expect(link("src/contract.md, line 3").getAttribute("href")).toBe(
    opens("resource://notes/src/contract.md"),
  );
  expect(link("the plan").getAttribute("href")).toBe(opens("resource://notes/src/plan.md"));
  expect(link("Planning").getAttribute("href")).toBe("/planning.md");
  expect(link("away").getAttribute("target")).toBe("_blank");
  expect(link("x")).toBeUndefined();
  // a chart draws in the built site alone: its table is named here
  expect(doc.body.textContent).not.toContain("FileAttachment");
  expect(link("src/costs.csv")).toBeDefined();
  expect(doc.querySelector("script")).toBeNull();
  expect(doc.body.textContent).not.toContain("owner: alice");
  expect(doc.querySelector("img")?.getAttribute("src")).toMatch(/^\/_image\?uri=/);
});

test("the address answers the site's pages and its pictures, and nothing else", async () => {
  const first = await ask("/");
  expect(first.status).toBe(200);
  expect(first.text).toContain('<html lang="fr">');
  expect(first.text).toContain("About &lt;the&gt; works");
  expect(first.text).toContain('href="/budget.md" aria-current="page"');
  expect(first.headers.get("content-security-policy")).toContain("default-src 'none'");
  expect((await ask("/%C3%A9t%C3%A9%20plan.md")).text).toContain("Summer</h1>");
  // listed, but not readable any more; and not of the site
  expect((await ask("/planning.md")).status).toBe(404);
  const other = await ask("/contents.md");
  expect(other.status).toBe(404);
  expect(other.to.read).not.toHaveBeenCalled();
  const image = (uri: string) => ask(`/_image?uri=${encodeURIComponent(uri)}`);
  const roof = await image("resource://notes/src/roof.png");
  expect([roof.status, roof.headers.get("content-type")]).toEqual([200, "image/png"]);
  expect((await image("resource://notes/src/page.html")).status).toBe(404);
  expect((await image("https://example.org/a.png")).status).toBe(400);
  const open = await ask("/_open?uri=resource%3A%2F%2Fnotes%2Fsrc%2Fplan.md");
  expect(open.status).toBe(204);
  expect(open.to.open).toHaveBeenCalledWith("resource://notes/src/plan.md");
  expect((await ask("/", reach(), "POST")).status).toBe(405);
});

function draw(model: object) {
  const client = new ClientStub("test");
  const data = vi.spyOn(client, "model");
  const show = (next: object) => data.mockReturnValue({ labels: TEXTS, ...next } as never);
  show(model);
  const props = { client, surfaceId: "s", props: {}, node: {} } as unknown as ComponentProps;
  const { rerender } = render(<SiteReader {...props} />);
  return (next: object) => {
    show(next);
    rerender(<SiteReader {...props} props={{}} />);
  };
}

/** What the reader told the page of its document. */
const told = vi.hoisted(() => ({
  tools: [] as readonly EditorTool[],
  outline: undefined as DocumentOutline | undefined,
}));
vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<typeof import("@statewalker/core.shell.browser")>()),
  useDocument: (_id: string, document: typeof told) => void Object.assign(told, document),
}));

test("the outline lists the pages, marks the one shown, and turns the frame to another", async () => {
  let handler: ((r: Request) => Promise<Response>) | undefined;
  setOpener(() => async (_, h) => {
    handler = h;
    return { url: (path: string) => `http://ps-y.localhost${path}` } as Session;
  });
  setPage({ content: { read: reach().read }, run: vi.fn() } as never);
  draw({ name: "Works", session: "y", version: "1", pages: site.pages });
  const src = () => document.querySelector("iframe")?.getAttribute("src");
  await waitFor(() => expect(told.outline?.entries).toHaveLength(site.pages.length));
  const [first, , last] = told.outline?.entries ?? [];
  expect(told.outline?.active).toBe(first?.id);
  expect(told.tools.map((tool) => tool.id)).toEqual(["window"]);
  await act(async () => told.outline?.go(String(last?.id)));
  expect(src()).toBe(`http://ps-y.localhost${last?.id}`);
  const [, summer] = site.pages;
  await act(async () => {
    await handler?.(new Request("http://ps-y.localhost/%C3%A9t%C3%A9%20plan.md"));
  });
  expect(told.outline?.entries.find((e) => e.id === told.outline?.active)?.label).toBe(
    summer?.title,
  );
});

test("the frame shows the site, and stays on its page when the site is written again", async () => {
  let handler: ((r: Request) => Promise<Response>) | undefined;
  const open = vi.fn<Opener>(async (_, h) => {
    handler = h;
    return { url: (path: string) => `http://ps-x.localhost${path}` } as Session;
  });
  setOpener(() => open);
  const run = vi.fn(async () => ({}));
  setPage({ content: { read: reach().read }, run } as never);
  const again = draw({ name: "Works", session: "x", version: "1", pages: site.pages });
  const src = () => document.querySelector("iframe")?.getAttribute("src");
  await waitFor(() => expect(src()).toBe("http://ps-x.localhost/"));
  await handler?.(new Request("http://ps-x.localhost/%C3%A9t%C3%A9%20plan.md"));
  await handler?.(new Request("http://ps-x.localhost/_open?uri=resource%3A%2F%2Fnotes%2Fa.md"));
  expect(run).toHaveBeenCalledWith("system.files/open", { uri: "resource://notes/a.md" });
  again({ name: "New name", session: "x", version: "2", pages: site.pages });
  await waitFor(() => expect(src()).toBe("http://ps-x.localhost/%C3%A9t%C3%A9%20plan.md"));
  expect(open).toHaveBeenCalledTimes(1);
  expect(await (await handler?.(new Request("http://ps-x.localhost/")))?.text()).toContain(
    "New name",
  );
  expect(screen.getByRole("link").getAttribute("target")).toBe("_blank");
  // the session's shell refuses a page without a referrer
  expect(screen.getByRole("link").getAttribute("rel")).toBe("noopener");
  expect(screen.getByRole("link").getAttribute("referrerpolicy")).toBe("origin");
});

test("another tab serves the site already: this one takes an address of its own", async () => {
  const names: string[] = [];
  setOpener(() => async (name) => {
    names.push(name);
    if (names.length === 1) throw new Error("served by another client");
    return { url: (path: string) => `http://ps-${name}.localhost${path}` } as Session;
  });
  draw({ name: "Works", session: "z", version: "1", pages: site.pages });
  await waitFor(() =>
    expect(document.querySelector("iframe")?.getAttribute("src")).toMatch(
      /^http:\/\/ps-z-[0-9a-f]{8}\.localhost\/$/,
    ),
  );
  expect(names[0]).toBe("z");
  expect(document.body.textContent).not.toContain("another client");
});

test("no page yet, or no address of its own: it says so", async () => {
  const again = draw({ name: "Works", session: "y", version: "", pages: [] });
  expect(screen.getByText("No page is written yet.")).toBeTruthy();
  setOpener(() => undefined);
  again({ name: "Works", session: "y", version: "1", pages: site.pages });
  await waitFor(() => expect(screen.getByText(/no separate address/)).toBeTruthy());
});
