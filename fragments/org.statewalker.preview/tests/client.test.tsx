// @vitest-environment jsdom
// The client half in jsdom (statewalker/statewalker-root#859): it registers PreviewPanel (the
// preview views' tab is the view type's); the panel opens the view's session origin (a stand-in opener here: the
// shell needs a real browser) and frames it, its handler serving the output as the page's member;
// a new version reloads the frame; a page with no session origins says so; its buttons run the
// view's actions.

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, PreviewPanel, setOpener, start } from "../client/client.js";
import { PREVIEW_PANEL } from "../src/api.js";
import fragment from "../src/index.js";
import { TEXTS } from "../src/texts.js";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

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
  expect(await res?.text()).toBe("<p>hi</p>");
  expect(read).toHaveBeenCalledWith(`${WEB}/build/index.html`);
  fireEvent.click(screen.getByText("Construire"));
  expect(run).toHaveBeenLastCalledWith("preview-alice", { name: "build", context: {} });
  // Reload draws a new frame
  await act(async () => fireEvent.click(screen.getByText("Reload")));
  expect(screen.getByTitle("web")).not.toBe(frame);
  // the session's shell refuses a page that comes without a referrer
  const open = screen.getByRole("link");
  expect(open.getAttribute("rel")).toBe("noopener");
  expect(open.getAttribute("referrerpolicy")).toBe("origin");
});

test("a page with no session origins says nothing can be previewed", async () => {
  setOpener(undefined);
  const { props } = clientWith("preview-bob", model("pv-2"));
  render(<PreviewPanel {...props} />);
  await waitFor(() => expect(screen.getByText(TEXTS["view.nosessions"])).toBeTruthy());
});

test("nothing built yet: the panel says so", () => {
  setOpener(undefined);
  const { props } = clientWith("preview-carol", { ...model("pv-3"), built: false });
  render(<PreviewPanel {...props} />);
  expect(screen.getByText(TEXTS["view.nooutput"])).toBeTruthy();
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
