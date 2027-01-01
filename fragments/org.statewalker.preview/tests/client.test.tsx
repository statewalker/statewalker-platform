// @vitest-environment jsdom
// The client half in jsdom (statewalker/statewalker-root#859): it registers PreviewPanel (the
// preview views' tab is the view type's); the panel opens the view's session origin (a stand-in opener here: the
// shell needs a real browser) and frames it, its handler serving the output as the page's member;
// a new version reloads the frame; a page with no session origins says so; its buttons run the
// view's actions.

import { OpenSession, PointAt } from "@statewalker/fragment.chat/api";
import { setBreakpoints } from "@statewalker/system.files/breakpoints";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, opensAlone, PreviewPanel, setOpener, start } from "../client/client.js";
import { MESSAGE } from "../client/frame.js";
import { PREVIEW_PANEL } from "../src/api.js";
import fragment from "../src/index.js";
import { pageAnswer, pageRequest } from "../src/pages.js";
import { TEXTS } from "../src/texts.js";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const front = vi.hoisted(() => vi.fn());
vi.mock("@statewalker/core.shell.browser", async (real) => ({
  ...(await real<object>()),
  showView: front,
}));

afterEach(() => {
  document.body.innerHTML = "";
});

const WEB = "resource://w/web";

function clientWith(id: string, model: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === id ? model : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: id, props: {}, node: {} } as unknown as ComponentProps;
  return { props, run };
}

const model = (session: string) => ({
  labels: { ...TEXTS, "view.build": "Construire" },
  project: WEB,
  name: "web",
  projects: [{ uri: WEB, name: "web" }],
  output: `${WEB}/build`,
  built: true,
  session,
  version: 1,
  error: "",
});

test("the fragment declares PreviewPanel; activate registers it, the view type gives the tab", () => {
  expect(fragment.client?.components).toEqual([PREVIEW_PANEL]);
  const component = vi.fn();
  const surface = vi.fn();
  activate({ component, surface } as never);
  expect(component).toHaveBeenCalledWith(PREVIEW_PANEL, PreviewPanel);
  // the tab's title and icon are the view type's (ADR fragment-declaration-api, point 5)
  // it only says that its views show an embedded page
  expect(surface.mock.calls).toEqual([[{ match: expect.any(Function), embeds: true }]]);
  const type = fragment.contributes?.find((c) => c.kind === "viewType") as
    | { title?: string; icon?: string }
    | undefined;
  expect(type).toMatchObject({ title: "Preview", icon: "play" });
});

test("the panel frames the session origin, whose handler serves the output as the page reads it", async () => {
  const read = vi.fn(async (uri: string) =>
    uri === `${WEB}/build/index.html` ? new TextEncoder().encode("<p>hi</p>") : undefined,
  );
  start({ content: { read, write: vi.fn() } } as never);
  const handlers = new Map<string, (r: Request) => Promise<Response>>();
  setOpener(async (name, handler) => {
    handlers.set(name, handler);
    return {
      name,
      origin: `http://ps-${name}.localhost`,
      url: (p = "/") => `http://ps-${name}.localhost${p}`,
      close: async () => {},
    };
  });
  const { props, run } = clientWith("preview-alice", model("pv-1"));
  render(<PreviewPanel {...props} />);
  const frame = (await screen.findByTitle("web")) as HTMLIFrameElement;
  expect(frame.src).toBe("http://ps-pv-1.localhost/");
  const res = await handlers.get("pv-1")?.(new Request("http://ps-pv-1.localhost/"));
  // our script first, then the page as it was built
  expect(await res?.text()).toBe('<script src="/_preview/frame.js"></script><p>hi</p>');
  expect(read).toHaveBeenCalledWith(`${WEB}/build/index.html`);
  fireEvent.click(screen.getByLabelText("Construire"));
  expect(run).toHaveBeenLastCalledWith("preview-alice", { name: "build", context: {} });
  // Reload draws a new frame
  await act(async () => fireEvent.click(screen.getByLabelText("Reload")));
  expect(screen.getByTitle("web")).not.toBe(frame);
  // no tab of its own: on localhost its origin is another site, where nothing would answer it
  expect(screen.queryByRole("link")).toBeNull();
});

test("a page with no session origins says nothing can be previewed", async () => {
  setOpener(undefined);
  const { props } = clientWith("preview-bob", model("pv-2"));
  render(<PreviewPanel {...props} />);
  await waitFor(() => expect(screen.getByText(TEXTS["view.nosessions"])).toBeTruthy());
});

test("nothing built yet: the panel says so where the page will be, and builds it from there", () => {
  setOpener(undefined);
  const { props, run } = clientWith("preview-carol", { ...model("pv-3"), built: false });
  const { unmount } = render(<PreviewPanel {...props} />);
  expect(screen.getByText(TEXTS["view.nooutput"])).toBeTruthy();
  fireEvent.click(screen.getByText("Construire"));
  expect(run).toHaveBeenLastCalledWith("preview-carol", { name: "build", context: {} });
  unmount();
  // the page of a fragment that lacks only the build: its words, and the same button
  const page = {
    fragment: "x",
    version: "",
    problem: "Not built, says its fragment.",
    unbuilt: true,
  };
  const lacks = clientWith("preview-carl", { ...model("pv-3"), built: false, page });
  const shown = render(<PreviewPanel {...lacks.props} />);
  expect(screen.getByText(page.problem)).toBeTruthy();
  expect(screen.getByText("Construire")).toBeTruthy();
  shown.unmount();
  // another reason is one no build helps with
  const off = clientWith("preview-cleo", {
    ...model("pv-3"),
    built: false,
    page: { ...page, unbuilt: undefined },
  });
  render(<PreviewPanel {...off.props} />);
  expect(screen.queryByText("Construire")).toBeNull();
});

test("while the first build runs, the panel says so where the page will be", () => {
  setOpener(undefined);
  const page = { fragment: "x", version: "", problem: "Not built.", unbuilt: true };
  const { props } = clientWith("preview-cory", {
    ...model("pv-3"),
    built: false,
    building: true,
    page,
  });
  const shown = render(<PreviewPanel {...props} />);
  expect(screen.getByRole("status").textContent).toBe(TEXTS["view.first"]);
  expect(screen.queryByText("Not built.")).toBeNull();
  shown.unmount();
  // it has written a part of the page
  const half = clientWith("preview-cora", { ...model("pv-3"), built: true, building: true });
  render(<PreviewPanel {...half.props} />);
  expect(screen.getByRole("status").textContent).toBe(TEXTS["view.first"]);
});

test("the panel reads the project worked in, unless it stays on one", () => {
  setOpener(undefined);
  const projects = [
    { uri: WEB, name: "web" },
    { uri: "resource://w/api", name: "api" },
  ];
  const view = { ...model("pv-4"), projects, current: "resource://w/api" };
  const following = clientWith("preview-dan", view);
  const { unmount } = render(<PreviewPanel {...following.props} />);
  expect(following.run).toHaveBeenCalledWith("preview-dan", { name: "follow", context: {} });
  fireEvent.click(screen.getByLabelText("Stay on this project"));
  expect(following.run).toHaveBeenLastCalledWith("preview-dan", {
    name: "pin",
    context: { on: true },
  });
  unmount();
  const staying = clientWith("preview-eve", { ...view, pinned: WEB });
  render(<PreviewPanel {...staying.props} />);
  expect(staying.run).not.toHaveBeenCalled();
});

/** The panel over a session at `http://ps-<session>.localhost`, its page saying what it is told to
 * and hearing what it is asked. */
async function previewed(id: string, over: object, files: Record<string, string> = {}) {
  const read = vi.fn(async (uri: string) =>
    files[uri] === undefined ? undefined : new TextEncoder().encode(files[uri]),
  );
  start({ content: { read, write: vi.fn() } } as never);
  const session = `pv-${id}`;
  const origin = `http://ps-${session}.localhost`;
  let answer: (r: Request) => Promise<Response>;
  /** Another project's session opens once this is done. */
  let slow: Promise<unknown> = Promise.resolve();
  setOpener(async (name, its) => {
    answer = its;
    if (name !== session) {
      await slow;
      const other = `http://ps-${name}.localhost`;
      return { name, origin: other, url: (p = "/") => `${other}${p}`, close: async () => {} };
    }
    return { name, origin, url: (p = "/") => `${origin}${p}`, close: async () => {} };
  });
  const shown: Record<string, unknown> = { ...model(session), ...over };
  const { props, run } = clientWith(`preview-${id}`, shown);
  const view = render(<PreviewPanel {...props} />);
  const frame = () => screen.getByTitle("web") as HTMLIFrameElement;
  await screen.findByTitle("web");
  const asked = vi.fn();
  const listen = () => {
    const page = frame().contentWindow as Window;
    page.postMessage = asked as never;
  };
  listen();
  const tell = (message: object, from: { origin?: string } = {}) =>
    act(async () => {
      dispatchEvent(
        new MessageEvent("message", {
          data: { [MESSAGE]: message },
          origin,
          source: frame().contentWindow,
          ...from,
        }),
      );
    });
  const move = async (next: object) => {
    Object.assign(shown, next);
    view.rerender(<PreviewPanel {...props} />);
    await act(async () => void (await new Promise((r) => setTimeout(r, 200))));
  };
  const opens = (after: Promise<unknown>) => {
    slow = after;
  };
  return { run, frame, asked, opens, tell, move, origin, read, handler: () => answer };
}

test("a new build loads the page again where it is; new styles alone are taken in place", async () => {
  const { frame, asked, tell, move, origin } = await previewed("live", {});
  const first = frame();
  await tell({ kind: "start", path: "/about?x=1" });
  expect((screen.getByLabelText("Address in the site") as HTMLInputElement).value).toBe(
    "/about?x=1",
  );
  await move({ version: 2 });
  expect(asked.mock.calls).toEqual([[{ [MESSAGE]: { do: "reload" } }, origin]]);
  expect(frame()).toBe(first);
  await tell({ kind: "start", path: "/about?x=1" });
  asked.mockClear();
  await move({ styles: 3 });
  expect(asked.mock.calls).toEqual([[{ [MESSAGE]: { do: "styles" } }, origin]]);
  // a page that has not started (it failed before our script) is drawn again, at its address
  await move({ version: 4 });
  await move({ version: 5 });
  expect(frame()).not.toBe(first);
  expect(frame().src).toBe(`${origin}/about?x=1`);
});

test("while a build runs, the page of the last one stays, and what is written is not shown half", async () => {
  const { frame, asked, tell, move } = await previewed("half", { ended: true });
  const shown = frame();
  await tell({ kind: "start", path: "/" });
  asked.mockClear();
  await move({ building: true });
  await move({ version: 3 });
  await move({ version: 4, built: false });
  expect(frame()).toBe(shown);
  expect(asked).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toBe(TEXTS["view.rebuilding"]);
  await move({ version: 5, built: true, building: false });
  expect(asked.mock.calls).toEqual([[{ [MESSAGE]: { do: "reload" } }, expect.anything()]]);
  expect(screen.queryByRole("status")).toBeNull();
});

test("files written before the view hears of a first build are no page of a last one", async () => {
  const { move } = await previewed("early-files", { ended: false });
  await move({ version: 3, building: true });
  expect(document.querySelector("iframe")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe(TEXTS["view.first"]);
});

test("a page that starts as soon as its frame is there is heard", async () => {
  const origin = "http://ps-pv-early.localhost";
  // told in the turn the frame is put in the document, before anything else runs
  const watch = new MutationObserver(() => {
    const frame = document.querySelector("iframe");
    if (!frame) return;
    watch.disconnect();
    const data = { [MESSAGE]: { kind: "start", path: "/early" } };
    dispatchEvent(new MessageEvent("message", { data, origin, source: frame.contentWindow }));
  });
  watch.observe(document.body, { childList: true, subtree: true });
  await previewed("early", {});
  await waitFor(() =>
    expect((screen.getByLabelText("Address in the site") as HTMLInputElement).value).toBe("/early"),
  );
});

test("what the page writes and its errors show in the console, at their place in the sources", async () => {
  const js = "const a = 1;\nthrow new Error('no');\n";
  const { tell, origin } = await previewed(
    "console",
    {},
    {
      [`${WEB}/build/src/main.js`]: js,
      [`${WEB}/build/src/main.js.map`]: JSON.stringify({
        version: 3,
        sources: ["main.ts"],
        mappings: "AAAA;AACA;AACA",
      }),
    },
  );
  await tell({ kind: "start", path: "/" });
  await tell({ kind: "log", level: "log", text: "hello" });
  await tell({ kind: "log", level: "log", text: "hello" });
  await tell({
    kind: "log",
    level: "error",
    text: "Uncaught Error: no",
    at: `${origin}/src/main.js:2:7`,
  });
  // another page saying so is not heard
  await tell({ kind: "log", level: "error", text: "forged" }, { origin: "http://elsewhere" });
  fireEvent.click(screen.getByText("Console"));
  expect(screen.getByText("hello").parentElement?.textContent).toBe("2hello");
  expect(screen.queryByText("forged")).toBeNull();
  expect(await screen.findByText("src/main.ts:2")).toBeTruthy();
  // a page that loads again starts with an empty console
  await tell({ kind: "start", path: "/" });
  expect(screen.queryByText("Uncaught Error: no")).toBeNull();
});

test("what a page tells that our script would not is not taken: the studio stays", async () => {
  const { tell, origin } = await previewed("odd", {});
  await tell({ kind: "start", path: "/" });
  fireEvent.click(screen.getByText("Console"));
  await tell({ kind: "log", level: "log", text: { a: 1 } });
  await tell({ kind: "log", level: "loud", text: "no such level" });
  await tell({ kind: "log", level: "log", text: "x".repeat(20_000) });
  await tell({ kind: "path", path: { a: 1 } });
  await tell({ kind: "reached", at: 7 });
  await tell({ kind: "log", level: "log", text: "as ours", at: { a: 1 } });
  expect(screen.getByText("as ours")).toBeTruthy();
  expect(document.querySelectorAll("li[data-level]")).toHaveLength(1);
  expect((screen.getByLabelText("Address in the site") as HTMLInputElement).value).toBe("/");
  expect(origin).toContain("pv-odd");
});

test("a module's map is read once for all that the page writes, until it starts again", async () => {
  const map = `${WEB}/build/src/main.js.map`;
  const { tell, origin, read } = await previewed(
    "maps",
    {},
    { [map]: JSON.stringify({ version: 3, sources: ["main.ts"], mappings: "AAAA;AACA" }) },
  );
  const reads = () => read.mock.calls.filter(([uri]) => uri === map).length;
  await tell({ kind: "start", path: "/" });
  for (let i = 0; i < 20; i++)
    await tell({
      kind: "log",
      level: "log",
      text: `frame ${i}`,
      at: `${origin}/src/main.js:${(i % 2) + 1}:1`,
    });
  expect(reads()).toBe(1);
  await tell({ kind: "start", path: "/" });
  await tell({ kind: "log", level: "log", text: "again", at: `${origin}/src/main.js:1:1` });
  expect(reads()).toBe(2);
});

test("a breakpoint set loads the page again; one that moves with the text typed does not", async () => {
  const { asked, tell } = await previewed("stops", {});
  const uri = `${WEB}/src/main.ts`;
  await tell({ kind: "start", path: "/" });
  await act(async () => setBreakpoints(uri, [3]));
  expect(asked).toHaveBeenCalledTimes(1);
  await tell({ kind: "start", path: "/" });
  for (const line of [4, 5, 6]) await act(async () => setBreakpoints(uri, [line]));
  await act(async () => setBreakpoints("resource://w/other/a.ts", [1]));
  expect(asked).toHaveBeenCalledTimes(1);
  await act(async () => setBreakpoints(uri, []));
  expect(asked).toHaveBeenCalledTimes(2);
  localStorage.clear();
});

test("a failed build says so over the last good one, with its errors", async () => {
  const problems = [
    { uri: `${WEB}/src/main.ts`, path: "src/main.ts", line: 3, message: "';' expected" },
  ];
  const { run } = await previewed("failed", { failed: "failed", problems, builds: 4 });
  expect(screen.getByRole("alert").textContent).toContain(TEXTS["view.failed"]);
  expect(screen.getByText("src/main.ts:3")).toBeTruthy();
  expect(screen.getByText("';' expected")).toBeTruthy();
  expect(screen.getByTitle("web")).toBeTruthy();
  await waitFor(() =>
    expect(run).toHaveBeenCalledWith("preview-failed", { name: "builds", context: {} }),
  );
});

test("a page that a fragment answers: asked as this member, loaded again with each version", async () => {
  const { frame, asked, tell, move, origin, handler } = await previewed("page", {
    built: false,
    page: { fragment: "org.x", file: `${WEB}/main.ts`, version: "a" },
  });
  const request = vi.fn(async (_fragment: string, path: string, init: object) => {
    const query = Object.fromEntries(new URLSearchParams(path.split("?")[1]));
    const got = pageRequest({ path: "page", query, ...init } as never);
    const headers: [string, string][] = [["content-type", "text/html"]];
    const body = new TextEncoder().encode(`<p>${got?.method} ${got?.url}</p>`);
    return new Response(pageAnswer({ status: 200, headers, body }).body as BodyInit);
  });
  start({ request } as never);
  const shown = await handler()(new Request(`${origin}/a?b=1`));
  expect(await shown.text()).toBe(
    `<script src="/_preview/frame.js"></script><p>GET ${origin}/a?b=1</p>`,
  );
  expect(request).toHaveBeenCalledWith(
    "org.x",
    expect.stringContaining("page?"),
    expect.anything(),
  );
  const first = frame();
  await tell({ kind: "start", path: "/a" });
  await move({ page: { fragment: "org.x", file: `${WEB}/main.ts`, version: "b" } });
  expect(asked.mock.calls).toEqual([[{ [MESSAGE]: { do: "reload" } }, origin]]);
  expect(frame()).toBe(first);
  // what answered a form is not sent again: its address is loaded anew
  await tell({ kind: "start", path: "/a" });
  await handler()(new Request(`${origin}/a`, { method: "POST", body: "x" }));
  await move({ page: { fragment: "org.x", file: `${WEB}/main.ts`, version: "c" } });
  expect(frame()).not.toBe(first);
  // it can't answer: why, in its place
  await move({ page: { fragment: "org.x", file: "f", version: "", problem: "Not built" } });
  expect(screen.getByText("Not built")).toBeTruthy();
  expect(screen.queryByTitle("web")).toBeNull();
});

test("a built page asks the fragment that answers for the project for what the output has not", async () => {
  const { frame, asked, tell, move, origin, handler } = await previewed(
    "both",
    { page: { fragment: "org.x", file: `${WEB}/api.ts`, version: "a" } },
    { [`${WEB}/build/index.html`]: "<p>built</p>" },
  );
  const request = vi.fn(async (_fragment: string, path: string, init: object) => {
    const query = Object.fromEntries(new URLSearchParams(path.split("?")[1]));
    const got = pageRequest({ path: "page", query, ...init } as never);
    const body = new TextEncoder().encode(`${got?.method} ${got?.url}`);
    return new Response(pageAnswer({ status: 200, headers: [], body }).body as BodyInit);
  });
  start({
    request,
    content: {
      read: async (uri: string) =>
        uri === `${WEB}/build/index.html` ? new TextEncoder().encode("<p>built</p>") : undefined,
    },
  } as never);
  const says = async (path: string, init?: RequestInit) =>
    (await handler()(new Request(`${origin}${path}`, init))).text();
  expect(await says("/")).toContain("<p>built</p>");
  expect(request).not.toHaveBeenCalled();
  expect(await says("/api/rows?n=1")).toBe(`GET ${origin}/api/rows?n=1`);
  // what sends something is the fragment's, at any address
  expect(await says("/", { method: "POST", body: "x" })).toBe(`POST ${origin}/`);
  // another version of either loads the page again
  for (const next of [
    { version: 2 },
    { page: { fragment: "org.x", file: `${WEB}/api.ts`, version: "b" } },
  ]) {
    await tell({ kind: "start", path: "/" });
    await move(next);
  }
  expect(asked.mock.calls).toEqual(Array(2).fill([{ [MESSAGE]: { do: "reload" } }, origin]));
  // while it can't answer, the output still shows, and why what it asks fails
  await move({ page: { fragment: "org.x", file: "f", version: "", problem: "Not built" } });
  expect(screen.getByRole("note").textContent).toBe("Not built");
  expect(frame()).toBeTruthy();
  // an address with a file of its own is asked of that file
  await move({
    page: {
      fragment: "org.x",
      file: `${WEB}/api.ts`,
      files: { "d/a b.json": `${WEB}/d/a b.json.ts` },
      version: "a",
    },
  });
  const askedFor = () =>
    new URLSearchParams(String(request.mock.calls.at(-1)?.[1]).split("?")[1]).get("file");
  await says("/d/a%20b.json");
  expect(askedFor()).toBe(`${WEB}/d/a b.json.ts`);
  await says("/d/other.json");
  expect(askedFor()).toBe(`${WEB}/api.ts`);
});

test("a file's own page starts there, without the preview's bar", async () => {
  setOpener(async (name) => ({
    name,
    origin: `http://ps-${name}.localhost`,
    url: (p = "/") => `http://ps-${name}.localhost${p}`,
    close: async () => {},
  }));
  const { props } = clientWith("preview-page", { ...model("pv-9"), only: "/notes/a.html" });
  render(<PreviewPanel {...props} />);
  const frame = (await screen.findByTitle("web")) as HTMLIFrameElement;
  expect(frame.src).toBe("http://ps-pv-9.localhost/notes/a.html");
  expect(screen.getByLabelText("Reload").closest(".hidden")).toBeTruthy();
});

test("a file's own page told only after its session is where the preview goes", async () => {
  const { move, frame } = await previewed("late", {});
  expect(frame().src).toBe("http://ps-pv-late.localhost/");
  await move({ only: "/notes/a.html" });
  expect(frame().src).toBe("http://ps-pv-late.localhost/notes/a.html");
});

test("after an address that answers no page, the next one is loaded by itself", async () => {
  const { asked, tell, frame, origin } = await previewed("data", {});
  const address = () => screen.getByLabelText("Address in the site") as HTMLInputElement;
  const goTo = async (path: string) => {
    fireEvent.change(address(), { target: { value: path } });
    await act(async () => void fireEvent.submit(address()));
  };
  await tell({ kind: "start", path: "/morning.html" });
  await goTo("/data/morning.json");
  expect(asked.mock.calls).toEqual([
    [{ [MESSAGE]: { do: "go", path: "/data/morning.json" } }, origin],
  ]);
  expect(address().value).toBe("/data/morning.json");
  // it holds no script of ours: nothing would hear a request
  await goTo("/guests.html");
  expect(asked).toHaveBeenCalledTimes(1);
  expect(frame().src).toBe(`${origin}/guests.html`);
});

test("a project that is built and has no page says that, and offers no build", () => {
  setOpener(undefined);
  const { props } = clientWith("preview-cyd", { ...model("pv-3"), built: false, ended: true });
  render(<PreviewPanel {...props} />);
  expect(screen.getByText(TEXTS["view.nopage"])).toBeTruthy();
  expect(screen.queryByText("Construire")).toBeNull();
});

test("an agent's question is answered by the page of the last build, with its console", async () => {
  const asks = { id: "q1", project: WEB, path: "/sales.html" };
  const { run, asked, tell, move, origin } = await previewed("asked", {});
  const told = () =>
    run.mock.calls
      .map(([, a]) => a as { name: string; context: object })
      .filter((a) => a.name === "told");
  const wait = () => act(async () => void (await new Promise((r) => setTimeout(r, 200))));
  await tell({ kind: "start", path: "/" });
  // it goes to the page asked for, then reads it
  await move({ asked: asks });
  expect(asked.mock.calls).toEqual([[{ [MESSAGE]: { do: "go", path: "/sales.html" } }, origin]]);
  asked.mockClear();
  await tell({ kind: "start", path: "/sales.html" });
  expect(asked.mock.calls).toEqual([[{ [MESSAGE]: { do: "read", id: "q1" } }, origin]]);
  // a build wrote it meanwhile: what the old page says is not told
  asked.mockClear();
  await tell({ kind: "page", id: "q1", title: "Sales", text: "old" });
  await move({ version: 2 });
  await wait();
  expect(told()).toEqual([]);
  expect(asked.mock.calls).toEqual([[{ [MESSAGE]: { do: "reload" } }, origin]]);
  await tell({ kind: "start", path: "/sales.html" });
  await tell({ kind: "log", level: "error", text: "Uncaught Error: no" });
  await tell({ kind: "log", level: "log", text: "again" });
  await tell({ kind: "log", level: "log", text: "again" });
  await tell({ kind: "page", id: "other", title: "Sales", text: "not asked" });
  await tell({ kind: "page", id: "q1", title: "Sales", text: "new" });
  await wait();
  expect(told().map((a) => a.context)).toEqual([
    {
      id: "q1",
      title: "Sales",
      text: "new",
      path: "/sales.html",
      version: 2,
      errors: 1,
      console: [
        { level: "error", text: "Uncaught Error: no" },
        { level: "log", text: "again", times: 2 },
      ],
    },
  ]);
});

test("a question about another project shows that one, once", async () => {
  const { run, asked, tell, move } = await previewed("other", {});
  await tell({ kind: "start", path: "/" });
  await move({ asked: { id: "q2", project: "resource://w/api" } });
  await move({ builds: 9 });
  const shown = run.mock.calls.filter(([, a]) => (a as { name: string }).name === "project");
  expect(shown).toEqual([
    ["preview-other", { name: "project", context: { project: "resource://w/api" } }],
  ]);
  expect(asked).not.toHaveBeenCalled();
});

test("a page of another project is asked of that project's own frame, once it is there", async () => {
  const { asked, opens, tell, move } = await previewed("next", {});
  await tell({ kind: "start", path: "/" });
  let open = () => {};
  opens(new Promise<void>((done) => (open = done)));
  const api = "resource://w/api";
  await move({ asked: { id: "q3", project: api, path: "/nb.html" } });
  await move({ project: api, name: "api", output: `${api}/build`, session: "pv-next-api" });
  // the frame still shows the project before: it is asked nothing
  expect(asked).not.toHaveBeenCalled();
  open();
  await waitFor(() =>
    expect((screen.getByTitle("api") as HTMLIFrameElement).src).toBe(
      "http://ps-pv-next-api.localhost/nb.html",
    ),
  );
  expect(asked).not.toHaveBeenCalled();
});

test("a tab of its own is offered where it can show the page: on the application's own site (#941)", () => {
  const of = (host: string) => `https://ps-a.${host}/index.html`;
  expect(opensAlone(of("s.kitchen.example.com"), "kitchen.example.com")).toBe(true);
  expect(opensAlone(of("p.example.com"), "example.com")).toBe(true);
  expect(opensAlone(of("p.sessions.net"), "kitchen.example.com")).toBe(false);
  expect(opensAlone("http://ps-a.localhost:8101/", "localhost")).toBe(false);
});

// a notebook's page beside its blocks, and beside its text (statewalker-platform#1035)
test("one page in two views is served once, and another window's is said in words", async () => {
  start({ content: { read: vi.fn(async () => new Uint8Array()), write: vi.fn() } } as never);
  const url = (p = "/") => `http://ps-pv-twice.localhost${p}`;
  const session = { name: "pv-twice", origin: url(""), url, close: vi.fn(async () => {}) };
  const open = vi
    .fn(async () => session)
    .mockRejectedValueOnce(new Error('"app" is already served by another client'));
  setOpener(open);
  const shows = (id: string) =>
    render(<PreviewPanel {...clientWith(id, { ...model("pv-twice"), only: "/a.html" }).props} />);
  const refused = shows("preview-page-1");
  await screen.findByText(TEXTS["view.elsewhere"]);
  refused.unmount();
  shows("preview-page-1");
  await screen.findByTitle("web");
  shows("preview-page-2");
  await waitFor(() => expect(screen.getAllByTitle("web")).toHaveLength(2));
  expect(open).toHaveBeenCalledTimes(2);
  expect(session.close).not.toHaveBeenCalled();
});

test("elements chosen in the page go to the chat, with the project's files they are written in", async () => {
  const { tell, asked } = await previewed(
    "choose",
    { points: true },
    { [`${WEB}/src/app.tsx`]: "<b/>" },
  );
  const command = vi.fn(async (id: string) => (id === PointAt.id ? { id: "s7" } : {}));
  start({
    content: {
      read: async (uri: string) => (uri === `${WEB}/src/app.tsx` ? new Uint8Array(1) : undefined),
    },
    run: command,
  } as never);
  await tell({ kind: "start", path: "/list" });
  const button = { tag: "button", name: "Add", html: "<button>", path: "#add" };
  // nothing is taken before the person chooses, whatever the page tells
  await tell({ kind: "chosen", element: { ...button, places: [] } });
  expect(command).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Choose elements for the chat" }));
  expect(asked).toHaveBeenLastCalledWith(
    { [MESSAGE]: { do: "choose", on: true } },
    expect.any(String),
  );
  expect(screen.getByRole("status").textContent).toContain("Escape ends");
  await tell({ kind: "at", element: { ...button, places: [] } });
  expect(screen.getByRole("status").textContent).toBe("button “Add”");
  const places = [
    { file: "src/app.tsx", line: 4 },
    { file: "../secret.md", line: 1 },
    { file: "https://cdn/react.js", line: 1 },
    { file: "src/gone.tsx", line: 1 },
  ];
  await tell({ kind: "chosen", element: { ...button, places } });
  expect(command).toHaveBeenLastCalledWith(PointAt.id, {
    elements: [{ ...button, page: "/list", places: [{ uri: `${WEB}/src/app.tsx`, line: 4 }] }],
  });
  expect(screen.getByRole("status").textContent).toBe("In the chat: button “Add”");
  // a page that loads again meanwhile is told to go on; Escape there ends it, in the chat
  asked.mockClear();
  await tell({ kind: "start", path: "/list" });
  expect(asked).toHaveBeenLastCalledWith(
    { [MESSAGE]: { do: "choose", on: true } },
    expect.any(String),
  );
  await tell({ kind: "unchoosing" });
  expect(command).toHaveBeenLastCalledWith(OpenSession.id, { id: "s7" });
  expect(screen.queryByText("In the chat: button “Add”")).toBeNull();
});

test("an agent's steps are carried out one after another, in one page, as the person sees them", async () => {
  const steps = [
    { do: "type", name: "Task", text: "Tea" },
    { do: "click", name: "Add" },
    { do: "phone-width" },
    { do: "click", name: "Gone" },
    { do: "click", name: "Never" },
  ];
  const { run, asked, tell, move, frame } = await previewed("use", {});
  // drawn nowhere here: it is brought to the front, where the person sees it
  front.mockClear();
  const acts = (name: string) =>
    run.mock.calls
      .map(([, a]) => a as { name: string; context: Record<string, unknown> })
      .filter((a) => a.name === name)
      .map((a) => a.context);
  const last = () =>
    ((asked.mock.calls.at(-1)?.[0] ?? {}) as Record<string, Record<string, unknown>>)[MESSAGE] ??
    {};
  const shows = (text: string, more = {}) =>
    tell({ kind: "page", id: last().id, title: "web", text, ...more });
  const wait = (ms = 200) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
  await tell({ kind: "start", path: "/" });
  await tell({ kind: "log", level: "log", text: "before" });
  await move({ asked: { id: "u1", project: WEB, steps } });
  // it says that it takes them, and does nothing before it is the one
  const [{ by } = {}] = acts("take");
  expect(acts("take")).toEqual([{ id: "u1", by: expect.any(String) }]);
  expect(asked).not.toHaveBeenCalled();
  await move({ asked: { id: "u1", project: WEB, steps, by } });
  expect(front.mock.calls).toEqual([["preview-use"]]);
  expect(last()).toMatchObject({ do: "read" });
  await shows("Tasks\nNothing\nEnd");
  expect(last()).toMatchObject({ do: "act", step: steps[0] });
  expect(screen.getByRole("status").textContent).toContain('Type "Tea" in "Task"');
  await tell({ kind: "acted", id: "another" });
  expect(last()).toMatchObject({ do: "act" });
  await tell({ kind: "acted", id: last().id });
  await shows("Tasks\nNothing\nEnd");
  // this one leads to another page, which clears the console: its lines count all the same
  expect(last()).toMatchObject({ do: "act", step: steps[1] });
  await tell({ kind: "log", level: "error", text: "no" });
  await tell({ kind: "start", path: "/list" });
  expect(last()).toMatchObject({ do: "read" });
  // it starts once more before it told
  asked.mockClear();
  await tell({ kind: "start", path: "/list" });
  expect(last()).toMatchObject({ do: "read" });
  await tell({ kind: "log", level: "log", text: "there" });
  await shows("Tasks\nTea\nEnd");
  // (the width needs nothing of the page but to be looked at again)
  await wait(20);
  expect(frame().className).toContain("w-[390px]");
  await shows("Tasks\nTea\nTea\nEnd", { controls: [{ role: "button", name: "Add" }, "x"] });
  expect(last()).toMatchObject({ do: "act", step: steps[3] });
  await tell({ kind: "acted", id: last().id, problem: 'The page has no "Gone" to use' });
  await wait();
  expect(acts("told")).toEqual([
    {
      id: "u1",
      done: 3,
      problem: 'The page has no "Gone" to use',
      path: "/list",
      title: "web",
      added: ["Tea", "Tea"],
      removed: ["Nothing"],
      errors: 1,
      console: [
        { level: "error", text: "no" },
        { level: "log", text: "there" },
      ],
      controls: [{ role: "button", name: "Add" }],
    },
  ]);
  expect(screen.queryByRole("status")).toBeNull();
});

test("the person stops an agent's steps, and allows them again", async () => {
  const steps = [
    { do: "click", name: "Add" },
    { do: "click", name: "Pay" },
  ];
  const { run, asked, tell, move } = await previewed("stop", {});
  const acts = (name: string) =>
    run.mock.calls
      .map(([, a]) => a as { name: string; context: Record<string, unknown> })
      .filter((a) => a.name === name)
      .map((a) => a.context);
  const last = () =>
    ((asked.mock.calls.at(-1)?.[0] ?? {}) as Record<string, Record<string, unknown>>)[MESSAGE] ??
    {};
  await tell({ kind: "start", path: "/" });
  // another page of theirs does it
  await move({ asked: { id: "u0", project: WEB, steps, by: "another" } });
  expect(asked).not.toHaveBeenCalled();
  await move({ asked: { id: "u2", project: WEB, steps } });
  await move({ asked: { id: "u2", project: WEB, steps, by: acts("take")[0]?.by } });
  await tell({ kind: "page", id: last().id, title: "web", text: "" });
  expect(last()).toMatchObject({ step: steps[0] });
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(acts("stop")).toEqual([{ on: true }]);
  await move({ asked: null, barred: true });
  await tell({ kind: "acted", id: last().id });
  expect(last()).toMatchObject({ step: steps[0] });
  expect(acts("told")).toEqual([]);
  expect(screen.getByRole("status").textContent).toContain("it no longer uses this page");
  fireEvent.click(screen.getByRole("button", { name: "Allow again" }));
  expect(acts("stop")).toEqual([{ on: true }, { on: false }]);
});
