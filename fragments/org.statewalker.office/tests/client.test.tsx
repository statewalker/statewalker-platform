// @vitest-environment jsdom
// The client half in jsdom, the engines replaced by stand-ins (they draw with WebAssembly and
// layout, which jsdom lacks): it registers the three viewers, each reads its file through the page's
// content route, and says so when it cannot be read; a new revision is read again.

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, start } from "../client/client.js";
import { Frame, PageControl, ZoomControl } from "../client/frame.js";
import { SHEET_VIEWER } from "../src/api.js";
import fragment from "../src/index.js";
import { LABELS, type LabelKey } from "../src/labels.js";

const opened = vi.hoisted(() => ({ files: [] as { name: string; size: number }[] }));
vi.mock("@extend-ai/react-xlsx", () => ({
  XlsxViewerProvider: (p: { file: ArrayBuffer; fileName: string; children: unknown }) => {
    opened.files.push({ name: p.fileName, size: p.file.byteLength });
    return p.children;
  },
  XlsxViewer: () => <div>grid</div>,
  useXlsxViewer: () => ({ tabs: [], activeTabIndex: 0, setActiveTabIndex() {} }),
  useXlsxViewerZoom: () => ({ zoomScale: 100, setZoomScale() {} }),
}));

afterEach(() => {
  cleanup();
  opened.files.length = 0;
});

const viewers = () => {
  const found = new Map<string, ComponentType<ComponentProps>>();
  activate({ component: (name: string, c: never) => found.set(name, c) } as never);
  return found;
};
function propsFor(model: object): ComponentProps {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation((() => model) as never);
  return { client, surfaceId: "viewer", props: {}, node: {} } as unknown as ComponentProps;
}
const t = (key: LabelKey) => LABELS[key];

test("the client half registers the components the fragment declares", () => {
  expect([...viewers().keys()]).toEqual(fragment.client?.components);
});

test("a workbook is read through the content route, and again at a new revision", async () => {
  const read = vi.fn(async () => new Uint8Array(5));
  start({ content: { read, write: vi.fn() } } as never);
  const Viewer = viewers().get(SHEET_VIEWER) as ComponentType<ComponentProps>;
  const model = { uri: "resource://notes/a/budget.xlsx", title: "a/budget.xlsx", rev: "1" };
  const view = render(<Viewer {...propsFor(model)} />);
  await screen.findByText("grid");
  expect(read).toHaveBeenCalledWith(model.uri);
  expect(opened.files.at(-1)).toEqual({ name: "budget.xlsx", size: 5 });
  read.mockResolvedValue(new Uint8Array(9));
  view.rerender(<Viewer {...propsFor({ ...model, rev: "2" })} />);
  await waitFor(() => expect(opened.files.at(-1)?.size).toBe(9));
});

test("a file that cannot be read says so, in the view's language", async () => {
  start({ content: { read: vi.fn(async () => undefined), write: vi.fn() } } as never);
  const Viewer = viewers().get(SHEET_VIEWER) as ComponentType<ComponentProps>;
  const labels = { "viewer.failed": "Illisible." };
  render(<Viewer {...propsFor({ uri: "resource://n/a.xlsx", title: "a.xlsx", labels })} />);
  expect((await screen.findByRole("alert")).textContent).toBe("Illisible.");
});

test("a typed page number goes there, kept within the document", () => {
  const go = vi.fn();
  render(<PageControl t={t} label="Page" page={2} count={8} onGo={go} />);
  const field = screen.getByRole("textbox", { name: "Page" });
  fireEvent.change(field, { target: { value: "99" } });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(go).toHaveBeenLastCalledWith(8);
  fireEvent.change(field, { target: { value: "x" } });
  fireEvent.blur(field);
  expect(go).toHaveBeenCalledTimes(1);
  expect((field as HTMLInputElement).value).toBe("2");
});

test("zooming goes to the next step from the level in force, a fitted one's too", () => {
  const zoom = vi.fn();
  render(<ZoomControl t={t} zoom="fit-width" percent={87.4} fits onZoom={zoom} />);
  fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(zoom).toHaveBeenLastCalledWith(100);
  fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
  expect(zoom).toHaveBeenLastCalledWith(75);
});

test("a key for the file's own selection does not reach the application's shortcuts", () => {
  const app = vi.fn();
  window.addEventListener("keydown", app);
  render(
    <Frame bar={null}>
      <button type="button">cell</button>
    </Frame>,
  );
  const cell = screen.getByRole("button", { name: "cell" });
  fireEvent.keyDown(cell, { key: "Delete" });
  fireEvent.keyDown(cell, { key: "c", ctrlKey: true });
  expect(app).not.toHaveBeenCalled();
  fireEvent.keyDown(cell, { key: "s", ctrlKey: true });
  expect(app).toHaveBeenCalledTimes(1);
  window.removeEventListener("keydown", app);
});
